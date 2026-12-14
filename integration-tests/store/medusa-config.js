const { defineConfig } = require("@medusajs/framework/utils");

/** The smallest store that uses the plugin, for the integration tests. */
module.exports = defineConfig({
  admin: { disable: true },
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    http: { storeCors: "", adminCors: "", authCors: "", jwtSecret: "test", cookieSecret: "test" },
  },
  plugins: [
    {
      resolve: "@rayo-sms/medusa-plugin",
      options: { callbackSigningSecret: process.env.RAYO_SMS_CALLBACK_SIGNING_SECRET },
    },
  ],
  modules: [
    {
      resolve: "@medusajs/medusa/notification",
      options: {
        providers: [
          {
            resolve: "@rayo-sms/medusa-plugin/providers/rayo-sms",
            id: "rayo-sms",
            options: {
              channels: ["sms"],
              apiKey: "test-key",
              baseUrl: process.env.RAYO_SMS_BASE_URL,
              sender: "MyShop",
              trackDelivery: true,
              callbackId: "019b17c4-7c52-7d3a-9f5e-2b6a1c8d4e70",
            },
          },
        ],
      },
    },
  ],
});
