import { model } from "@medusajs/framework/utils";

/**
 * Where an SMS stands, as Rayo SMS last reported it. It has no mobile number and no text: the
 * notification has the number, and neither is needed to follow a delivery.
 */
export const RayoSmsDelivery = model.define("rayo_sms_delivery", {
  id: model.id({ prefix: "rsmsd" }).primaryKey(),
  /** The API's id of the SMS, its `internalSmsOutDeliveryId`. */
  message_id: model.text().unique(),
  /** The API's id of the request that sent it, which is the notification's `external_id` too. */
  request_id: model.text().nullable(),
  /** The Medusa notification that the SMS was sent for. */
  notification_id: model.text().index(),
  status: model.text(),
  error_description: model.text().nullable(),
  status_updated_at: model.dateTime(),
});
