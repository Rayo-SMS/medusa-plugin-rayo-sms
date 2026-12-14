import type {
  Logger,
  ProviderSendNotificationDTO,
  ProviderSendNotificationResultsDTO,
} from "@medusajs/framework/types";
import { AbstractNotificationProviderService, MedusaError } from "@medusajs/framework/utils";
import {
  RayoSmsApiError,
  RayoSmsClient,
  RayoSmsConnectionError,
  RayoSmsError,
  type SendSmsResult,
} from "@rayo-sms/sdk";
import { MissingValueError, renderTemplate, templatesProblem, type Templates } from "./templates";

/** The provider's options in `medusa-config.ts`. */
export interface RayoSmsOptions {
  /** Your Rayo SMS API key. Keep it in an environment variable. */
  apiKey: string;
  /** The API base URL of the brand you have an account with, such as `https://<base-url>`. */
  baseUrl: string;
  /** The sender id to send from, unless a notification has its own `from`. */
  sender: string;
  /** `true` to go through every step except delivery: nothing is sent and no credits are used. */
  simulate?: boolean;
  /** `true` to have Rayo SMS report the delivery status of every SMS to your store. */
  trackDelivery?: boolean;
  /**
   * The id of the callback that points to your store. Without it, the reports go to your account's
   * default callback, which may belong to another system. It has no effect without `trackDelivery`.
   */
  callbackId?: string;
  /**
   * SMS texts by template name, for notifications that have no `content.text`. Placeholders such as
   * `{{order.display_id}}` are filled from the notification's `data`.
   */
  templates?: Templates;
}

/** What Medusa passes to `send()`: the stored notification, whose `id` its type leaves out. */
type StoredNotification = ProviderSendNotificationDTO & { id?: string };

/** Sends Medusa notifications as SMS through the Rayo SMS Gateway API. */
export class RayoSmsNotificationService extends AbstractNotificationProviderService {
  static identifier = "rayo-sms";

  private readonly client: RayoSmsClient;
  private readonly sender: string;
  private readonly simulate: boolean;
  private readonly trackDelivery: boolean;
  private readonly callbackId: string | undefined;
  private readonly templates: ReadonlyMap<string, string>;

  /** Medusa calls this when it starts, so a wrong setting stops the store from starting. */
  static validateOptions(options: Record<string, unknown>): void {
    for (const name of ["apiKey", "baseUrl", "sender"]) {
      const value = options[name];
      if (typeof value !== "string" || value.trim() === "") {
        throw invalidData(`the '${name}' option is required.`);
      }
    }
    // An environment variable is always text, and the text "false" would count as true.
    for (const name of ["simulate", "trackDelivery"]) {
      if (options[name] !== undefined && typeof options[name] !== "boolean") {
        throw invalidData(`the '${name}' option must be true or false, not text.`);
      }
    }
    // An empty id would count as none, and send the reports to the default callback. So would an
    // environment variable that is not set, whose option is there without a value.
    const { callbackId } = options;
    const isGiven = callbackId !== undefined || (options.trackDelivery && "callbackId" in options);
    if (isGiven && (typeof callbackId !== "string" || !callbackId.trim())) {
      throw invalidData("the 'callbackId' option must be the id of one of your callbacks.");
    }
    if (options.templates !== undefined) {
      const problem = templatesProblem(options.templates);
      if (problem) throw invalidData(problem);
    }
    try {
      createClient(options as unknown as RayoSmsOptions);
    } catch (error) {
      throw error instanceof RayoSmsError ? invalidData(error.message) : error;
    }
  }

  constructor({ logger }: { logger: Logger }, options: RayoSmsOptions) {
    super();
    this.client = createClient(options);
    this.sender = options.sender.trim();
    this.simulate = options.simulate ?? false;
    this.trackDelivery = options.trackDelivery ?? false;
    this.callbackId = this.trackDelivery ? options.callbackId?.trim() : undefined;
    this.templates = new Map(Object.entries(options.templates ?? {}));
    if (this.simulate) {
      logger.warn("Rayo SMS: 'simulate' is on, so no SMS will be delivered.");
    }
  }

  /**
   * Sends the notification's `content.text`, or the text of its template, to its `to` number.
   *
   * A failed send is never repeated here, because one that failed on the way back may still have
   * been delivered.
   */
  async send(notification: StoredNotification): Promise<ProviderSendNotificationResultsDTO> {
    const smsBody = this.textOf(notification);

    let result: SendSmsResult;
    try {
      result = await this.client.sendSms({
        fromLabel: notification.from?.trim() || this.sender,
        toMobileNumber: toSingleMobileNumber(notification.to),
        smsBody,
        clientRequestId: notification.id,
        simulateSendFlag: this.simulate,
        callbackWhenProcessedFlag: this.trackDelivery,
        callbackId: this.callbackId,
      });
    } catch (error) {
      throw toMedusaError(error, notification.id);
    }
    return { id: result.smsServerRequestId ?? undefined };
  }

  private textOf({ content, template, data }: StoredNotification): string {
    if (content?.text?.trim()) return content.text;

    const templateText = this.templates.get(template);
    if (templateText === undefined) {
      throw invalidData(
        `the notification has no 'content.text', and the 'templates' option has no '${template}'.`,
      );
    }
    let text: string;
    try {
      text = renderTemplate(templateText, data);
    } catch (error) {
      if (!(error instanceof MissingValueError)) throw error;
      throw invalidData(
        `the notification's 'data' has no text or number for {{${error.placeholder}}}, which the ` +
          `template '${template}' needs.`,
      );
    }
    if (!text.trim()) throw invalidData(`the text of the template '${template}' came out empty.`);
    return text;
  }
}

function createClient({ apiKey, baseUrl }: RayoSmsOptions): RayoSmsClient {
  return new RayoSmsClient({ apiKey, baseUrl });
}

/** The longest international number has 15 digits, after an optional `00`. */
const SINGLE_NUMBER = /^\d{1,17}$/;

/**
 * Returns the one mobile number in `to`, without its punctuation.
 *
 * The API reads `,` and `;` as separators between recipients. `to` often comes from a checkout
 * form, so a shopper could otherwise make the store send to as many numbers as they type.
 */
function toSingleMobileNumber(to: string): string {
  const digits = to.replace(/[\s().\-/]/g, "").replace(/^\+/, "");
  if (!SINGLE_NUMBER.test(digits)) {
    // The number itself stays out of the message: Medusa logs it.
    throw invalidData("the notification's 'to' must be a single mobile number.");
  }
  return digits;
}

function toMedusaError(error: unknown, notificationId: string | undefined): unknown {
  if (!(error instanceof RayoSmsError)) return error;

  // Only a 4xx answer, or input the SDK refused to send, rules a delivery out.
  const mayHaveBeenSent =
    error instanceof RayoSmsConnectionError ||
    (error instanceof RayoSmsApiError && !(error.status >= 400 && error.status < 500));
  if (!mayHaveBeenSent) return invalidData(error.message);

  return new MedusaError(
    MedusaError.Types.UNEXPECTED_STATE,
    `Rayo SMS: ${error.message} The SMS may still have been sent: before sending it again, look it ` +
      `up by its client request id, ${notificationId ?? "which this notification does not have"}.`,
  );
}

function invalidData(message: string): MedusaError {
  return new MedusaError(MedusaError.Types.INVALID_DATA, `Rayo SMS: ${message}`);
}
