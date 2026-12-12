import { createRequire } from "node:module";
import { dirname } from "node:path";
import type { INotificationModuleService } from "@medusajs/framework/types";
import { BigNumber, Modules } from "@medusajs/framework/utils";
import { moduleIntegrationTestRunner } from "@medusajs/test-utils";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { startFakeApi } from "../test/fake-api";

let api: Awaited<ReturnType<typeof startFakeApi>>;
afterAll(() => api.close());

const { resolve } = createRequire(__filename);
const options = {
  channels: ["sms"],
  apiKey: "test-key",
  baseUrl: "",
  sender: "MyShop",
  templates: { "order-placed": "Order {{order.display_id}}: {{order.total}} {{order.currency}}" },
};

/** Runs the built plugin, found through the package's `exports`, in Medusa's Notification Module. */
moduleIntegrationTestRunner<INotificationModuleService>({
  moduleName: Modules.NOTIFICATION,
  // The runner finds the tables to create in the module's folder, so it needs that, not its name.
  resolve: dirname(resolve("@medusajs/notification/package.json")),
  moduleOptions: {
    providers: [
      {
        resolve: resolve("@rayo-sms/medusa-plugin/providers/rayo-sms"),
        id: "rayo-sms",
        options,
      },
    ],
  },
  hooks: {
    beforeModuleInit: async () => {
      api ??= await startFakeApi();
      options.baseUrl = api.baseUrl;
    },
  },
  testSuite: ({ service }) => {
    describe("the plugin in Medusa's Notification Module", () => {
      beforeEach(() => api.reset());

      const message = {
        to: "+306900000001",
        channel: "sms",
        template: "order-shipped",
        content: { text: "Your order has shipped." },
      };

      it("sends an SMS and stores the API's request id", async () => {
        const notification = await service.createNotifications(message);

        expect(notification).toMatchObject({
          provider_id: "rayo-sms",
          external_id: "sms-request-1",
          status: "success",
        });
        expect(api.requests).toHaveLength(1);
        expect(api.requests[0]?.body).toMatchObject({
          toMobileNumber: "306900000001",
          clientRequestId: notification.id,
        });
      });

      it("fills a template from the notification's data, with an amount as Medusa keeps it", async () => {
        const total = new BigNumber("49.9");
        await service.createNotifications({
          to: "+306900000001",
          channel: "sms",
          template: "order-placed",
          data: { order: { display_id: 42, total, currency: "EUR" } },
        });

        expect(api.requests[0]?.body.smsBody).toBe("Order 42: 49.9 EUR");
      });

      it("marks a failed send as a failure", async () => {
        api.answerWith({ status: 500, body: { error: "Internal error" } });

        await expect(service.createNotifications(message)).rejects.toThrow(
          "may still have been sent",
        );
        const [notification] = await service.listNotifications();
        expect(notification?.status).toBe("failure");
        expect(api.requests).toHaveLength(1);
      });
    });
  },
});
