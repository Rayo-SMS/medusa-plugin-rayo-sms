import { createHmac } from "node:crypto";
import { rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startFakeApi } from "../test/fake-api";

/** Made up: the test store checks callbacks with it, and the tests sign them with it. */
const SIGNING_SECRET = "test-signing-secret";
const PATH = "/hooks/rayo-sms/delivery-status";

let api: Awaited<ReturnType<typeof startFakeApi>>;
beforeAll(async () => {
  // Medusa looks for plugins and providers in node_modules, so "install" this one there.
  const link = join(__dirname, "../node_modules/@rayo-sms/medusa-plugin");
  rmSync(link, { force: true });
  symlinkSync(join(__dirname, ".."), link, "dir");

  api = await startFakeApi();
  // The runner reads the store's medusa-config.js before it sets its own `env` option.
  process.env.RAYO_SMS_BASE_URL = api.baseUrl;
  process.env.RAYO_SMS_CALLBACK_SIGNING_SECRET = SIGNING_SECRET;
});
afterAll(() => api.close());

/** Runs a small Medusa store with the built plugin, and calls it as Rayo SMS does. */
medusaIntegrationTestRunner({
  cwd: join(__dirname, "store"),
  testSuite: ({ api: store, getContainer }) => {
    describe("delivery status callbacks", () => {
      const onStatusUpdated = vi.fn();
      let notificationId: string;

      beforeAll(() => {
        getContainer()
          .resolve(Modules.EVENT_BUS)
          .subscribe("rayo_sms.status_updated", async ({ data }) => onStatusUpdated(data));
      });

      beforeEach(async () => {
        onStatusUpdated.mockClear();
        const notification = await getContainer()
          .resolve(Modules.NOTIFICATION)
          .createNotifications({
            to: "+306900000001",
            channel: "sms",
            template: "order-shipped",
            content: { text: "Your order has shipped." },
          });
        notificationId = notification.id;
      });

      function callback(status: string, overrides: Record<string, string> = {}) {
        return {
          internalSmsOutDeliveryId: "message-1",
          smsServerRequestId: "sms-request-1",
          clientRequestId: notificationId,
          mobileNumber: "306900000001",
          status,
          lastStatusUpdatedTimestampUtc: "2026-12-12T10:00:00Z",
          ...overrides,
        };
      }

      /** Posts a callback signed as the API signs it, and returns the HTTP status. */
      async function post(body: object, secret = SIGNING_SECRET, sentAt = new Date()) {
        const payload = JSON.stringify(body);
        const date = sentAt.toUTCString();
        const signed = ["post", "application/json", PATH, payload, date].join(",");
        const response = await store.post(PATH, payload, {
          headers: {
            "Content-Type": "application/json",
            Date: date,
            "X-app-rayosms-com-Signature": createHmac("sha256", secret)
              .update(signed)
              .digest("hex"),
          },
          validateStatus: () => true,
        });
        return response.status;
      }

      async function deliveries() {
        const { data } = await getContainer()
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({
            entity: "rayo_sms_delivery",
            fields: ["message_id", "request_id", "notification_id", "status", "error_description"],
          });
        return data;
      }

      it("asks the API to report the delivery status", () => {
        expect(api.requests.at(-1)?.body).toMatchObject({
          callbackWhenProcessedFlag: true,
          callbackId: "019b17c4-7c52-7d3a-9f5e-2b6a1c8d4e70",
          clientRequestId: notificationId,
        });
      });

      it("stores the status and tells the store about it", async () => {
        expect(await post(callback("sent"))).toBe(200);
        expect(
          await post(
            callback("not_delivered", {
              errorDescription: "Absent subscriber",
              lastStatusUpdatedTimestampUtc: "2026-12-12T10:00:05Z",
            }),
          ),
        ).toBe(200);

        const stored = {
          message_id: "message-1",
          request_id: "sms-request-1",
          notification_id: notificationId,
          status: "not_delivered",
          error_description: "Absent subscriber",
        };
        expect(await deliveries()).toEqual([expect.objectContaining(stored)]);
        await vi.waitFor(() => expect(onStatusUpdated).toHaveBeenCalledTimes(2));
        expect(onStatusUpdated).toHaveBeenLastCalledWith(stored);
      });

      it("stores no error description when the API says that there is no error", async () => {
        expect(await post(callback("delivered", { errorDescription: "no error" }))).toBe(200);

        expect(await deliveries()).toEqual([
          expect.objectContaining({ status: "delivered", error_description: null }),
        ]);
        await vi.waitFor(() =>
          expect(onStatusUpdated).toHaveBeenCalledWith(
            expect.objectContaining({ status: "delivered", error_description: null }),
          ),
        );
      });

      it("tells the store when the callback comes again after the event bus failed", async () => {
        const emit = vi
          .spyOn(getContainer().resolve(Modules.EVENT_BUS), "emit")
          .mockRejectedValueOnce(new Error("The event bus is down."));
        expect(await post(callback("not_delivered"))).toBe(500);
        expect(emit).toHaveBeenCalledOnce();
        expect(await deliveries()).toEqual([]);

        expect(await post(callback("not_delivered"))).toBe(200);
        expect(await deliveries()).toEqual([expect.objectContaining({ status: "not_delivered" })]);
        await vi.waitFor(() => expect(onStatusUpdated).toHaveBeenCalledTimes(1));
        emit.mockRestore();
      });

      it("ignores a callback that comes again, or too late", async () => {
        const delivered = callback("delivered", {
          lastStatusUpdatedTimestampUtc: "2026-12-12T10:00:05Z",
        });
        expect(await Promise.all([post(delivered), post(delivered)])).toEqual([200, 200]);
        expect(await post(callback("sent"))).toBe(200);
        expect(await post(callback("not_delivered"))).toBe(200);
        // Only a final status may replace "delivered", whatever the time says.
        for (const time of ["2026-12-12T10:00:05Z", "2026-12-12T10:00:06Z"]) {
          expect(await post(callback("sent", { lastStatusUpdatedTimestampUtc: time }))).toBe(200);
        }

        expect(await deliveries()).toEqual([expect.objectContaining({ status: "delivered" })]);
        await vi.waitFor(() => expect(onStatusUpdated).toHaveBeenCalled());
        expect(onStatusUpdated).toHaveBeenCalledTimes(1);
      });

      it("refuses a callback that is not signed, signed with another secret, or old", async () => {
        const warn = vi.spyOn(getContainer().resolve(ContainerRegistrationKeys.LOGGER), "warn");
        const unsigned = await store.post(PATH, callback("delivered"), {
          validateStatus: () => true,
        });
        expect(unsigned.status).toBe(401);
        expect(warn).not.toHaveBeenCalled();
        expect(await post(callback("delivered"), "another-secret")).toBe(401);
        const anHourAgo = new Date(Date.now() - 3_600_000);
        expect(await post(callback("delivered"), SIGNING_SECRET, anHourAgo)).toBe(401);
        expect(await deliveries()).toEqual([]);
        expect(warn).toHaveBeenCalledExactlyOnceWith(
          expect.stringContaining("refused a delivery status callback"),
        );
        warn.mockRestore();
      });

      it("accepts but does not store an SMS that another system sent", async () => {
        expect(await post(callback("delivered", { clientRequestId: "noti_unknown" }))).toBe(200);
        expect(await post(callback("delivered", { clientRequestId: "" }))).toBe(200);
        expect(await deliveries()).toEqual([]);
        expect(onStatusUpdated).not.toHaveBeenCalled();
      });

      it("refuses a signed body that is not a delivery status", async () => {
        expect(await post({ hello: "world" })).toBe(400);
        for (const lastStatusUpdatedTimestampUtc of ["", "yesterday"]) {
          expect(await post(callback("delivered", { lastStatusUpdatedTimestampUtc }))).toBe(400);
        }
        expect(await post({ ...callback("sent"), lastStatusUpdatedTimestampUtc: undefined })).toBe(
          400,
        );
        expect(await deliveries()).toEqual([]);
      });
    });
  },
});
