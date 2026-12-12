import { ModuleProvider, Modules } from "@medusajs/framework/utils";
import { RayoSmsNotificationService } from "./service";

export default ModuleProvider(Modules.NOTIFICATION, {
  services: [RayoSmsNotificationService],
});
