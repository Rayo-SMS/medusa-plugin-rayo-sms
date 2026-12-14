import type { Logger } from "@medusajs/framework/types";
import { MedusaError } from "@medusajs/framework/utils";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RayoSmsNotificationService, type RayoSmsOptions } from "../src/providers/rayo-sms/service";
import { startFakeApi } from "./fake-api";

const NUMBER = "306900000001";
const TEXT = "Η παραγγελία σας στάλθηκε.";

let api: Awaited<ReturnType<typeof startFakeApi>>;
const warn = vi.fn();

beforeAll(async () => {
  api = await startFakeApi();
});
afterAll(() => api.close());
beforeEach(() => {
  api.reset();
  warn.mockClear();
});

function options(overrides: Record<string, unknown> = {}) {
  return { apiKey: "test-key", baseUrl: api.baseUrl, sender: "MyShop", ...overrides };
}

function provider(overrides: Partial<RayoSmsOptions> = {}) {
  return new RayoSmsNotificationService({ logger: { warn } as unknown as Logger }, {
    ...options(),
    ...overrides,
  } as RayoSmsOptions);
}

function notification(overrides: Record<string, unknown> = {}) {
  return {
    id: "noti_1",
    to: NUMBER,
    channel: "sms",
    template: "order-shipped",
    content: { text: TEXT },
    ...overrides,
  } as Parameters<RayoSmsNotificationService["send"]>[0];
}

async function failureOf(promise: Promise<unknown>): Promise<MedusaError> {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(MedusaError);
  return error as MedusaError;
}

describe("validateOptions", () => {
  it("accepts complete options", () => {
    expect(() => RayoSmsNotificationService.validateOptions(options())).not.toThrow();
    expect(() =>
      RayoSmsNotificationService.validateOptions(options({ simulate: true })),
    ).not.toThrow();
  });

  it.each(["apiKey", "baseUrl", "sender"])("requires '%s'", (name) => {
    for (const value of [undefined, "", "  "]) {
      expect(() => RayoSmsNotificationService.validateOptions(options({ [name]: value }))).toThrow(
        `Rayo SMS: the '${name}' option is required.`,
      );
    }
  });

  it("rejects a base URL that would send the API key unencrypted", () => {
    expect(() =>
      RayoSmsNotificationService.validateOptions(options({ baseUrl: "http://api.example.com" })),
    ).toThrow("must be an https URL");
  });

  it.each(["simulate", "trackDelivery"])(
    "rejects '%s' given as text, because the text 'false' would count as true",
    (name) => {
      expect(() =>
        RayoSmsNotificationService.validateOptions(options({ [name]: "false" })),
      ).toThrow(`'${name}' option must be true or false`);
    },
  );
});

describe("validateOptions with callbackId", () => {
  it.each(["", "  ", 1, null])(
    "rejects %j, which would mean the default callback",
    (callbackId) => {
      expect(() => RayoSmsNotificationService.validateOptions(options({ callbackId }))).toThrow(
        "the 'callbackId' option must be the id of one of your callbacks",
      );
    },
  );

  it("rejects an environment variable that is not set, but only when delivery is tracked", () => {
    const validate = (overrides: Record<string, unknown>) => () =>
      RayoSmsNotificationService.validateOptions(options(overrides));
    expect(validate({ trackDelivery: true, callbackId: undefined })).toThrow("'callbackId' option");
    expect(validate({ trackDelivery: false, callbackId: undefined })).not.toThrow();
    expect(validate({ trackDelivery: true })).not.toThrow();
  });
});

describe("validateOptions with templates", () => {
  const validate = (templates: unknown) => () =>
    RayoSmsNotificationService.validateOptions(options({ templates }));

  it("accepts texts with and without placeholders", () => {
    expect(
      validate({
        "order-placed": "Order {{ order.display_id }}: {{order.items.0.title}} {a} }",
        plain: "Thanks!",
      }),
    ).not.toThrow();
  });

  it.each([null, "text", ["text"]])("rejects %j, which is not an object", (templates) => {
    expect(validate(templates)).toThrow("the 'templates' option must be an object");
  });

  it.each(["", "  ", 1, null])("rejects the text %j", (text) => {
    expect(validate({ "order-placed": text })).toThrow("'order-placed' must be a text");
  });

  it.each(["{{}}", "{{order id}}", "{{order.}}", "{{order", "order}}", "{{{order}}}"])(
    "rejects the malformed placeholder in %j, before a customer sees it",
    (text) => {
      expect(validate({ "order-placed": text })).toThrow(
        "'order-placed' has a malformed placeholder",
      );
    },
  );
});

describe("send", () => {
  it("sends the notification's text and returns the API's request id", async () => {
    await expect(provider().send(notification())).resolves.toEqual({ id: "sms-request-1" });

    expect(api.requests).toHaveLength(1);
    expect(api.requests[0]).toMatchObject({ method: "POST", url: "/v1/send_sms" });
    expect(api.requests[0]?.headers.authorization).toBe("Bearer test-key");
    expect(api.requests[0]?.body).toEqual({
      fromLabel: "MyShop",
      toMobileNumber: NUMBER,
      smsBody: TEXT,
      clientRequestId: "noti_1",
      simulateSendFlag: false,
      callbackWhenProcessedFlag: false,
    });
  });

  it("prefers the notification's own sender", async () => {
    await provider().send(notification({ from: "Sales" }));
    expect(api.requests[0]?.body.fromLabel).toBe("Sales");
  });

  it("asks for delivery status callbacks when told to", async () => {
    await provider({ trackDelivery: true }).send(notification());
    expect(api.requests[0]?.body.callbackWhenProcessedFlag).toBe(true);
    expect(api.requests[0]?.body).not.toHaveProperty("callbackId");
  });

  it("chooses the store's callback, but only when it asks for callbacks", async () => {
    const callbackId = "019b17c4-7c52-7d3a-9f5e-2b6a1c8d4e70";
    await provider({ trackDelivery: true, callbackId: ` ${callbackId} ` }).send(notification());
    expect(api.requests[0]?.body).toMatchObject({ callbackWhenProcessedFlag: true, callbackId });

    await provider({ callbackId }).send(notification());
    expect(api.requests[1]?.body).not.toHaveProperty("callbackId");
  });

  it("simulates when told to, and says so at startup", async () => {
    await provider({ simulate: true }).send(notification());
    expect(api.requests[0]?.body.simulateSendFlag).toBe(true);
    expect(warn).toHaveBeenCalledOnce();

    warn.mockClear();
    provider();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["+30 690 000 0001", "306900000001"],
    ["+30 (690) 000-0001", "306900000001"],
    ["0030 690.000.0001", "00306900000001"],
    ["690 000 0001", "6900000001"],
  ])("removes the punctuation of %s", async (to, expected) => {
    await provider().send(notification({ to }));
    expect(api.requests[0]?.body.toMobileNumber).toBe(expected);
  });

  it.each([
    "306900000001;306900000002",
    "306900000001,306900000002",
    "306900000001 306900000002",
    "306900000001\n306900000002",
    "customer@example.com",
    "",
  ])("refuses %j, which is not a single number, without repeating it", async (to) => {
    const error = await failureOf(provider().send(notification({ to })));

    expect(error.type).toBe(MedusaError.Types.INVALID_DATA);
    expect(error.message).toBe("Rayo SMS: the notification's 'to' must be a single mobile number.");
    expect(api.requests).toHaveLength(0);
  });

  it.each([undefined, null, {}, { text: "  " }])("refuses content %j", async (content) => {
    const error = await failureOf(provider().send(notification({ content })));

    expect(error.type).toBe(MedusaError.Types.INVALID_DATA);
    expect(error.message).toContain("no 'content.text'");
    expect(api.requests).toHaveLength(0);
  });

  describe("with a template", () => {
    const templates = {
      "order-shipped": "{{name}}, η παραγγελία {{ order.display_id }} στάλθηκε.",
    };
    const data = { name: "Μαρία", order: { display_id: 42 } };
    const send = (overrides: Record<string, unknown>) =>
      provider({ templates }).send(notification({ content: undefined, data, ...overrides }));

    it("fills the placeholders from the notification's data", async () => {
      await send({});

      expect(api.requests[0]?.body.smsBody).toBe("Μαρία, η παραγγελία 42 στάλθηκε.");
    });

    it("prefers the notification's own text", async () => {
      await send({ content: { text: TEXT } });

      expect(api.requests[0]?.body.smsBody).toBe(TEXT);
    });

    it("does not treat a value as a template or a replacement pattern", async () => {
      await send({ data: { ...data, name: "{{order.display_id}} $& $1" } });

      expect(api.requests[0]?.body.smsBody).toBe(
        "{{order.display_id}} $& $1, η παραγγελία 42 στάλθηκε.",
      );
    });

    it.each([undefined, null, {}, { order: {} }, { order: { display_id: null } }])(
      "refuses data %j, which lacks a value",
      async (order) => {
        const error = await failureOf(send({ data: order && { name: "Μαρία", ...order } }));

        expect(error.type).toBe(MedusaError.Types.INVALID_DATA);
        expect(error.message).toMatch(/no text or number for \{\{[\w.]+\}\}/);
        expect(error.message).not.toContain("Μαρία");
        expect(api.requests).toHaveLength(0);
      },
    );

    it.each([{ a: 1 }, ["a"], true, NaN])("refuses the value %j", async (name) => {
      const error = await failureOf(send({ data: { ...data, name } }));

      expect(error.message).toContain("no text or number for {{name}}");
      expect(api.requests).toHaveLength(0);
    });

    it("finds only the data's own values", async () => {
      const inherited = provider({ templates: { "order-shipped": "{{constructor.name}}" } });

      await failureOf(inherited.send(notification({ content: undefined, data: {} })));
      expect(api.requests).toHaveLength(0);
    });

    it.each(["unknown", "constructor"])("refuses the unknown template '%s'", async (template) => {
      const error = await failureOf(send({ template }));

      expect(error.type).toBe(MedusaError.Types.INVALID_DATA);
      expect(error.message).toContain(`the 'templates' option has no '${template}'`);
      expect(api.requests).toHaveLength(0);
    });

    it("refuses a text that comes out empty", async () => {
      const empty = provider({ templates: { "order-shipped": "{{name}}" } });
      const error = await failureOf(
        empty.send(notification({ content: undefined, data: { name: " " } })),
      );

      expect(error.message).toContain("came out empty");
      expect(api.requests).toHaveLength(0);
    });
  });

  it("reports an SMS the API rejected", async () => {
    api.answerWith({
      status: 422,
      body: {
        error: "Cannot save the SMS Request",
        result: { resultCode: "-1", resultDescription: "ERROR: From label is not yours" },
      },
    });
    const error = await failureOf(provider().send(notification()));

    expect(error.type).toBe(MedusaError.Types.INVALID_DATA);
    expect(error.message).not.toContain("may still have been sent");
    expect(api.requests).toHaveLength(1);
  });

  it.each([
    ["the connection drops", "hang up" as const],
    ["the server fails", { status: 500, body: { error: "Internal error" } }],
    ["the answer cannot be read", { status: 200, body: "<html></html>" }],
  ])("sends once and warns of a possible delivery when %s", async (_case, answer) => {
    api.answerWith(answer);
    const error = await failureOf(provider().send(notification()));

    expect(error.type).toBe(MedusaError.Types.UNEXPECTED_STATE);
    expect(error.message).toContain("may still have been sent");
    expect(error.message).toContain("noti_1");
    expect(error.message).not.toContain(NUMBER);
    expect(error.message).not.toContain(TEXT);
    expect(api.requests).toHaveLength(1);
  });
});
