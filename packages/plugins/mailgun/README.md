# @ever-works/mailgun-plugin

Mailgun email provider plugin for Ever Works (Notifications v2, EW-650).

- **Category**: `email-provider`
- **Capabilities**: `email-outbound`, `email-inbound`
- **API**: Mailgun Messages API (form-encoded) + signed inbound routes; US (`api.mailgun.net`) and EU (`api.eu.mailgun.net`) regions.

## Settings

| Key                 | Secret | Env var                       | Required |
| ------------------- | ------ | ----------------------------- | -------- |
| `apiKey`            | yes    | `MAILGUN_API_KEY`             | yes      |
| `domain`            | no     | `MAILGUN_DOMAIN`              | yes      |
| `region`            | no     | `MAILGUN_REGION` (`us`/`eu`)  | no (us)  |
| `webhookSigningKey` | yes    | `MAILGUN_WEBHOOK_SIGNING_KEY` | inbound  |

## Notes

- Outbound is built on the official **`mailgun.js`** SDK (`messages.create`); metadata is forwarded as Mailgun `v:` custom variables.
- Inbound HMAC verification uses Node `crypto` — Mailgun ships no SDK helper for inbound-route signature checking.
- Inbound verifies the Mailgun **HMAC-SHA256** signature — `HMAC(signingKey, timestamp + token)` compared in constant time — and decodes both JSON and form-urlencoded webhook shapes. When no signing key is set, inbound webhooks are **refused** (`401`); only `EMAIL_INBOUND_ALLOW_UNSIGNED=true` (that exact string, for a local stack with no public webhook URL) accepts them unsigned.
- `parseInboundWebhook` maps Mailgun's parsed fields (`sender`/`recipient`/`subject`/`body-plain`/`body-html`). Mailgun posts a mail with files as `multipart/form-data`: the API reads the form and hands the plugin the same fields as JSON, with the files (name, type, base64 content) under `multipart-files`. They become the attachments of the message, an inline image with its Content-ID from `content-id-map`.
- At most 20 files and 25 MB are kept per mail (`INBOUND_EMAIL_BODY_LIMIT`). A file over a limit is left out and still listed by name with the reason; the text and the other files arrive. The signature check is the same with and without files.
