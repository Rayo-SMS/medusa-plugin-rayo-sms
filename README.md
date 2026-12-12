# Rayo SMS plugin for Medusa

The official [Medusa](https://medusajs.com) plugin for sending SMS notifications through the Rayo SMS Gateway API. It
adds a provider to Medusa's Notification Module, built on [`@rayo-sms/sdk`](https://www.npmjs.com/package/@rayo-sms/sdk).

## Requirements

- Medusa 2.23.2 or later
- Node.js 22.23.4 or later
- A Rayo SMS account with an API key and a registered sender id

## Setup

Install the plugin in the folder of your Medusa application, the one with `medusa-config.ts`. Use the package manager of
your project:

```bash
npm install @rayo-sms/medusa-plugin
```

Then add the provider to the Notification Module in `medusa-config.ts`:

```ts
module.exports = defineConfig({
  // ...
  modules: [
    {
      resolve: "@medusajs/medusa/notification",
      options: {
        providers: [
          // Medusa's default provider, for the notifications in the admin.
          {
            resolve: "@medusajs/medusa/notification-local",
            id: "local",
            options: { channels: ["feed"] },
          },
          {
            resolve: "@rayo-sms/medusa-plugin/providers/rayo-sms",
            id: "rayo-sms",
            options: {
              channels: ["sms"],
              apiKey: process.env.RAYO_SMS_API_KEY,
              baseUrl: process.env.RAYO_SMS_BASE_URL,
              sender: "MyShop",
              simulate: process.env.NODE_ENV !== "production",
            },
          },
        ],
      },
    },
  ],
});
```

Your own `providers` list replaces Medusa's default one, so keep the `feed` provider and any others you use.

| Option      | Required | Description                                                                                                           |
| ----------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `channels`  | Yes      | The notification channels this provider handles. Medusa allows one provider per channel.                              |
| `apiKey`    | Yes      | Your API key, from **Actions → Settings** in the web application. Keep it in an environment variable.                 |
| `baseUrl`   | Yes      | The API address of your Rayo SMS business, such as `https://api.rayosms.com`. See [Support](#support) for the others. |
| `sender`    | Yes      | The sender id to send from: one that is registered in your account.                                                   |
| `simulate`  | No       | `true` to go through every step except delivery: nothing is sent and no credits are used. Default: `false`.           |
| `templates` | No       | SMS texts by template name. See [Templates](#templates).                                                              |

The store does not start when a required option is missing or malformed.

While `simulate` is on, the plugin logs a warning that no SMS will be delivered. Look for it when the first SMS is sent,
not when the store starts: Medusa creates the provider only then.

## Sending an SMS

Create a notification on the `sms` channel, for example in a subscriber. The SMS is the notification's `content.text`:

```ts
import { Modules } from "@medusajs/framework/utils";

const notifications = container.resolve(Modules.NOTIFICATION);

await notifications.createNotifications({
  to: "+306900000001",
  channel: "sms",
  template: "order-shipped",
  content: { text: "Your order has shipped." },
});
```

- **`to`** is one mobile number. Spaces, dashes, dots, slashes, parentheses and a leading `+` are fine. A number without
  a country code is read as one of your account's default country. Anything else, including a list of numbers, is
  refused, so a shopper cannot make your store text several numbers from one phone field.
- **`from`** is optional and replaces the `sender` option for this SMS.
- **`template`** names the text to send when there is no `content.text`. See [Templates](#templates).

Medusa stores the API's request id as the notification's `external_id`. The notification's own `id` is sent to the API
as the client request id, so you can find the SMS from either side.

### Templates

Instead of writing each text in your code, you can keep them in the `templates` option, under names you choose:

```ts
options: {
  // ...
  templates: {
    "order-placed": "{{name}}, we have received your order {{order.display_id}}. Total: {{total}}",
  },
}
```

A notification with that `template` and no `content.text` gets the text, filled in from its `data`:

```ts
await notifications.createNotifications({
  to: "+306900000001",
  channel: "sms",
  template: "order-placed",
  data: { name: "Maria", order: { display_id: 42 }, total: "€49.90" },
});
```

- **Placeholders** are `{{name}}`, or `{{order.display_id}}` for a value inside another. A malformed one stops the store
  from starting.
- **Every placeholder needs a text or a number.** If one is missing, the send fails and no SMS goes out.
- **Amounts are written as plain numbers**, such as `49.9`. Format prices and dates in your code, as in the example.
- **Medusa stores `data` and shows it to admin users**, so never put one-time codes or other secrets in it.
- **Be careful with text that shoppers type**, such as their name. It goes out under your sender id, to a number they
  typed as well, and a long value makes the SMS cost more. Limit its length, and leave out anything with a link.

### When a send fails

`createNotifications` throws, and Medusa stores the notification with the status `failure`. The plugin never sends an SMS
again by itself.

After a timeout, a dropped connection or a server error, the SMS may have been sent even though no answer arrived, and
the error says so. Look the SMS up by its client request id before you send it again. This matters most if you use
Medusa's `idempotency_key`: creating a notification again with the key of a failed one sends it again.

## Support

- **Using or installing the plugin:** write to <support@rayosms.com> or use our
  [contact form](https://app.rayosms.com/contact_us?locale=en).
- **A bug or an idea:** open an [issue](https://github.com/Rayo-SMS/rayo-sms-medusa-plugin/issues). Leave out API keys,
  mobile numbers and message texts, because issues are public.
- **Your account,** such as credits, sender ids or API keys: contact the Rayo SMS business you have the account with. It
  is the one whose address you use as `baseUrl`:

| Business                               | `baseUrl`                 | Email                 | Contact form                                     |
| -------------------------------------- | ------------------------- | --------------------- | ------------------------------------------------ |
| [rayo.gr](https://www.rayo.gr)         | `https://sms-api.rayo.gr` | <support@rayo.gr>     | [Contact us](https://sms.rayo.gr/contact_us)     |
| [rayosms.com](https://www.rayosms.com) | `https://api.rayosms.com` | <support@rayosms.com> | [Contact us](https://app.rayosms.com/contact_us) |
| [rayosms.nl](https://www.rayosms.nl)   | `https://api.rayosms.nl`  | <support@rayosms.nl>  | [Contact us](https://app.rayosms.nl/contact_us)  |

## Versions

Until version 1.0, a new minor version, such as 0.2.0, may change the plugin's options or behaviour. Read
[CHANGELOG.md](CHANGELOG.md) before you upgrade.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to set up the project, run the checks and release.

## Licence

[MIT](LICENSE)
