import { Module } from "@medusajs/framework/utils";
import type { LoaderOptions } from "@medusajs/framework/types";
import { signingSecretsOf, type RayoSmsPluginOptions } from "./options";
import { RayoSmsModuleService } from "./service";

/** The name to resolve the module's service by, from Medusa's container. */
export const RAYO_SMS_MODULE = "rayoSms";

/** Runs when the store starts, so that a wrong option stops it from starting. */
async function checkOptions({ options }: LoaderOptions<RayoSmsPluginOptions>): Promise<void> {
  signingSecretsOf(options);
}

export default Module(RAYO_SMS_MODULE, { service: RayoSmsModuleService, loaders: [checkOptions] });
