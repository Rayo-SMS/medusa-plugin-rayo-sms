import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { parseDeliveryStatusCallback, RayoSmsInvalidArgumentError } from "@rayo-sms/sdk";
import { RAYO_SMS_MODULE } from "../../../../modules/rayo-sms";
import { SIGNATURE_HEADER, type RayoSmsModuleService } from "../../../../modules/rayo-sms/service";

/** The event a store can subscribe to, emitted each time an SMS's status changes. */
const STATUS_UPDATED = "rayo_sms.status_updated";

/** What the API sends as the error description of an SMS that has no error. */
const NO_ERROR = "no error";

/**
 * Takes a delivery status callback from Rayo SMS. Anyone can call this address, so nothing in the
 * request is used before its signature has been checked.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const rayoSms = req.scope.resolve<RayoSmsModuleService>(RAYO_SMS_MODULE);
  if (!(await rayoSms.takesCallbacks())) {
    warnOfRefusal(req, "the plugin has no 'callbackSigningSecret'.");
    res.sendStatus(404);
    return;
  }

  const rawBody = req.rawBody ? Buffer.from(req.rawBody).toString("utf8") : "";
  const genuine = await rayoSms.isGenuine({
    headers: req.headers,
    path: new URL(req.originalUrl, "http://localhost").pathname,
    rawBody,
  });
  if (!genuine) {
    warnOfRefusal(
      req,
      "its signature does not match, or it is more than five minutes old. Check the " +
        "'callbackSigningSecret', the server's clock, and that no proxy changes the path.",
    );
    res.sendStatus(401);
    return;
  }

  let callback;
  try {
    callback = parseDeliveryStatusCallback(rawBody);
  } catch (error) {
    if (!(error instanceof RayoSmsInvalidArgumentError)) throw error;
    res.sendStatus(400);
    return;
  }

  // The SDK checks only the SMS's id and its status.
  const statusUpdatedAt = new Date(callback.lastStatusUpdatedTimestampUtc);
  if (Number.isNaN(statusUpdatedAt.getTime())) {
    res.sendStatus(400);
    return;
  }

  // The account may send SMS from other systems too, and they all report to this address.
  const notificationId = callback.clientRequestId;
  if (!notificationId || !(await notificationExists(req, notificationId))) {
    res.sendStatus(200);
    return;
  }

  const update = {
    message_id: callback.internalSmsOutDeliveryId,
    request_id: callback.smsServerRequestId || null,
    notification_id: notificationId,
    status: callback.status,
    error_description: errorDescriptionOf(callback.errorDescription),
  };
  const eventBus = req.scope.resolve(Modules.EVENT_BUS);
  await rayoSms.recordStatus({ ...update, status_updated_at: statusUpdatedAt }, () =>
    eventBus.emit({ name: STATUS_UPDATED, data: update }),
  );
  res.sendStatus(200);
}

/** Anyone can call this address, so the log gets at most one warning a minute. */
const WARNING_INTERVAL_MS = 60_000;
let lastWarningAt = -Infinity;

/** Tells the merchant why no status arrives, when the request looks like a callback. */
function warnOfRefusal(req: MedusaRequest, reason: string): void {
  const now = Date.now();
  if (now - lastWarningAt < WARNING_INTERVAL_MS) return;
  if (!Object.keys(req.headers).some((name) => SIGNATURE_HEADER.test(name))) return;
  lastWarningAt = now;
  req.scope
    .resolve(ContainerRegistrationKeys.LOGGER)
    .warn(`Rayo SMS: refused a delivery status callback, because ${reason}`);
}

function errorDescriptionOf(description: string | undefined): string | null {
  return description && description !== NO_ERROR ? description : null;
}

async function notificationExists(req: MedusaRequest, id: string): Promise<boolean> {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "notification",
    fields: ["id"],
    filters: { id },
  });
  return data.length > 0;
}
