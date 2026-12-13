import { defineMiddlewares } from "@medusajs/framework/http";

export default defineMiddlewares({
  routes: [
    {
      matcher: "/hooks/rayo-sms/delivery-status",
      methods: ["POST"],
      // The signature covers the body exactly as it arrived.
      bodyParser: { preserveRawBody: true, sizeLimit: "10kb" },
    },
  ],
});
