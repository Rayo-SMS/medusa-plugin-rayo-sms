import { MedusaError } from "@medusajs/framework/utils";

/** The plugin's options, in the `plugins` list of `medusa-config.ts`. */
export interface RayoSmsPluginOptions {
  /**
   * The signing secret of the callback that points to your store. Without it, the plugin takes no
   * callbacks. While you move to another callback, give the secrets of both.
   */
  callbackSigningSecret?: string | string[];
}

/** Returns the signing secrets, none when the option is not set. */
export function signingSecretsOf(options: RayoSmsPluginOptions | undefined): string[] {
  const value: unknown = options?.callbackSigningSecret;
  if (value === undefined) return [];
  const secrets: unknown[] = Array.isArray(value) ? value : [value];
  if (
    secrets.length === 0 ||
    !secrets.every((secret) => typeof secret === "string" && secret.trim() !== "")
  ) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Rayo SMS: the 'callbackSigningSecret' option must be a text that is not empty, or a list of them.",
    );
  }
  return (secrets as string[]).map((secret) => secret.trim());
}
