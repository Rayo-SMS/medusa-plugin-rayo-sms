import { describe, expect, it } from "vitest";
import { signingSecretsOf, type RayoSmsPluginOptions } from "../src/modules/rayo-sms/options";

describe("signingSecretsOf", () => {
  it("takes one secret, or both while one replaces the other", () => {
    expect(signingSecretsOf({ callbackSigningSecret: "new" })).toEqual(["new"]);
    expect(signingSecretsOf({ callbackSigningSecret: ["old", "new"] })).toEqual(["old", "new"]);
  });

  it("leaves out a space or a line break that was copied with the secret", () => {
    expect(signingSecretsOf({ callbackSigningSecret: ["old\n", " new"] })).toEqual(["old", "new"]);
  });

  it("gives none when the option is not set", () => {
    expect(signingSecretsOf(undefined)).toEqual([]);
    expect(signingSecretsOf({})).toEqual([]);
  });

  it.each([[""], [" "], [[]], [["old", ""]], [null], [42]])("rejects %j", (secret) => {
    const options = { callbackSigningSecret: secret } as unknown as RayoSmsPluginOptions;
    expect(() => signingSecretsOf(options)).toThrow("'callbackSigningSecret' option must be");
  });
});
