# Changelog

All notable changes to the Rayo SMS plugin for Medusa are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Each release sets `version` in `package.json` and is tagged
in git (e.g. `v1.0.0`).

## [Unreleased]

## [0.2.0] - 2026-12-14

Delivery tracking: know whether each SMS reached the phone.

### Added

- Delivery tracking: the plugin can take Rayo SMS's delivery status callbacks at `/hooks/rayo-sms/delivery-status`,
  check their signature, store the latest status of each SMS, and emit `rayo_sms.status_updated` when it changes. To use
  it, add a callback for your store to your Rayo SMS account, add the plugin to `plugins` with its
  `callbackSigningSecret`, set the provider's new `trackDelivery` and `callbackId` options, and run
  `npx medusa db:migrate`. Stores that change nothing work as before.

## [0.1.0] - 2026-12-12

The first release: send SMS from a Medusa store.

### Added

- A provider for Medusa's Notification Module that sends SMS through the Rayo SMS Gateway API, set up with your API key,
  the API base URL and a sender id. The store does not start when one of them is missing.
- The text of an SMS comes from the notification's `content.text`, or from the `templates` option, with placeholders such
  as `{{order.display_id}}` that are filled from the notification's `data`. A placeholder without a value fails the send.
- `simulate` goes through every step except delivery, so nothing is sent and no credits are used.
- A notification goes to exactly one mobile number, so that a shopper cannot make the store text several numbers from one
  phone field.
- Medusa stores the API's request id as the notification's `external_id`, and the API gets the notification's `id` as the
  client request id.
- The plugin never repeats a failed send by itself. When an SMS may have been sent although no answer arrived, the error
  says so.

[Unreleased]: https://github.com/Rayo-SMS/rayo-sms-medusa-plugin/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/Rayo-SMS/rayo-sms-medusa-plugin/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Rayo-SMS/rayo-sms-medusa-plugin/releases/tag/v0.1.0
