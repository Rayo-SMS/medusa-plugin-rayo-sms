import type { Context } from "@medusajs/framework/types";
import {
  generateEntityId,
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
} from "@medusajs/framework/utils";
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex";
import { FINAL_DELIVERY_STATUSES, verifyCallbackSignature } from "@rayo-sms/sdk";
import { RayoSmsDelivery } from "./models/rayo-sms-delivery";
import { signingSecretsOf, type RayoSmsPluginOptions } from "./options";

export interface DeliveryUpdate {
  message_id: string;
  request_id: string | null;
  notification_id: string;
  status: string;
  error_description: string | null;
  status_updated_at: Date;
}

/** The parts of a callback request that its signature covers. */
export interface CallbackRequest {
  headers: Record<string, string | string[] | undefined>;
  path: string;
  rawBody: string;
}

/** Every Rayo SMS business has a header of its own, such as `X-app-rayosms-com-Signature`. */
export const SIGNATURE_HEADER = /^x-[a-z0-9-]+-signature$/;

const FINAL = FINAL_DELIVERY_STATUSES.map(() => "?").join(", ");

export class RayoSmsModuleService extends MedusaService({ RayoSmsDelivery }) {
  private readonly signingSecrets: string[];

  constructor(dependencies: Record<string, unknown>, options?: RayoSmsPluginOptions) {
    super(...arguments);
    this.signingSecrets = signingSecretsOf(options);
  }

  /** Whether the store is set up to take delivery status callbacks. */
  async takesCallbacks(): Promise<boolean> {
    return this.signingSecrets.length > 0;
  }

  /** Whether a callback comes from Rayo SMS, and was sent in the last minutes. */
  async isGenuine({ headers, path, rawBody }: CallbackRequest): Promise<boolean> {
    if (this.signingSecrets.length === 0) return false;
    const text = (name: string) => {
      const value = headers[name];
      return typeof value === "string" ? value : undefined;
    };
    for (const name of Object.keys(headers).filter((header) => SIGNATURE_HEADER.test(header))) {
      const genuine = await verifyCallbackSignature({
        signingSecret: this.signingSecrets,
        signature: text(name),
        contentType: text("content-type"),
        path,
        payload: rawBody,
        date: text("date"),
      });
      if (genuine) return true;
    }
    return false;
  }

  /**
   * Stores an SMS's status and, if it changed, calls `announce` before the change is committed.
   * When `announce` fails, the change is undone, so the API's next try announces it again.
   */
  @InjectManager()
  async recordStatus(
    update: DeliveryUpdate,
    announce: () => Promise<void>,
    @MedusaContext() context: Context<EntityManager> = {},
  ): Promise<void> {
    await this.recordStatus_(update, announce, context);
  }

  /**
   * Callbacks can arrive twice, at the same time or in the wrong order, so this is one statement
   * that only moves forward: a late "sent" must not hide a "delivered".
   */
  @InjectTransactionManager()
  protected async recordStatus_(
    update: DeliveryUpdate,
    announce: () => Promise<void>,
    @MedusaContext() context: Context<EntityManager> = {},
  ): Promise<void> {
    const rows = await context.transactionManager!.execute<{ id: string }[]>(
      `INSERT INTO rayo_sms_delivery AS delivery
         (id, message_id, request_id, notification_id, status, error_description, status_updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (message_id) WHERE deleted_at IS NULL DO UPDATE SET
         status = excluded.status,
         error_description = excluded.error_description,
         status_updated_at = excluded.status_updated_at,
         updated_at = now()
       WHERE delivery.status <> excluded.status AND delivery.status_updated_at <= excluded.status_updated_at
         AND (excluded.status IN (${FINAL}) OR delivery.status NOT IN (${FINAL}))
       RETURNING id`,
      [
        generateEntityId(undefined, "rsmsd"),
        update.message_id,
        update.request_id,
        update.notification_id,
        update.status,
        update.error_description,
        update.status_updated_at,
        ...FINAL_DELIVERY_STATUSES,
        ...FINAL_DELIVERY_STATUSES,
      ],
    );
    if (rows.length > 0) await announce();
  }
}
