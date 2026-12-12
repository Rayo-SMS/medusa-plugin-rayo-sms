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
}

/** What Medusa passes to `send()`: the stored notification, whose `id` its type leaves out. */
type StoredNotification = ProviderSendNotificationDTO & { id?: string };

/** Sends Medusa notifications as SMS through the Rayo SMS Gateway API. */
export class RayoSmsNotificationService extends AbstractNotificationProviderService {
  static identifier = "rayo-sms";

  private readonly client: RayoSmsClient;
  private readonly sender: string;
  private readonly simulate: boolean;

  /** Medusa calls this when it starts, so a wrong setting stops the store from starting. */
  static validateOptions(options: Record<string, unknown>): void {
    for (const name of ["apiKey", "baseUrl", "sender"]) {
      const value = options[name];
      if (typeof value !== "string" || value.trim() === "") {
        throw invalidData(`the '${name}' option is required.`);
      }
    }
    // An environment variable is always text, and the text "false" would count as true.
    if (options.simulate !== undefined && typeof options.simulate !== "boolean") {
      throw invalidData("the 'simulate' option must be true or false, not text.");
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
    if (this.simulate) {
      logger.warn("Rayo SMS: 'simulate' is on, so no SMS will be delivered.");
    }
  }

  /**
   * Sends the notification's `content.text` to its `to` number.
   *
   * A failed send is never repeated here, because one that failed on the way back may still have
   * been delivered.
   */
  async send(notification: StoredNotification): Promise<ProviderSendNotificationResultsDTO> {
    const smsBody = notification.content?.text;
    if (!smsBody?.trim()) {
      throw invalidData("the notification has no 'content.text' to send.");
    }

    let result: SendSmsResult;
    try {
      result = await this.client.sendSms({
        fromLabel: notification.from?.trim() || this.sender,
        toMobileNumber: toSingleMobileNumber(notification.to),
        smsBody,
        clientRequestId: notification.id,
        simulateSendFlag: this.simulate,
      });
    } catch (error) {
      throw toMedusaError(error, notification.id);
    }
    return { id: result.smsServerRequestId ?? undefined };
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
