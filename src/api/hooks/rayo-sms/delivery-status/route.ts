import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { parseDeliveryStatusCallback, RayoSmsInvalidArgumentError } from "@rayo-sms/sdk";
import { RAYO_SMS_MODULE } from "../../../../modules/rayo-sms";
import type { RayoSmsModuleService } from "../../../../modules/rayo-sms/service";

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
  const changed = await rayoSms.recordStatus({
    ...update,
    status_updated_at: new Date(callback.lastStatusUpdatedTimestampUtc),
  });
  if (changed) {
    await req.scope.resolve(Modules.EVENT_BUS).emit({ name: STATUS_UPDATED, data: update });
  }
  res.sendStatus(200);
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
