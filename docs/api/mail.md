---
id: mail
title: Mail System
sidebar_label: Mail
sidebar_position: 9
---

# Mail System

The mail system handles all transactional email delivery for the platform, supporting SMTP, Resend, and a development faker provider. Emails are rendered using Handlebars templates and triggered by domain events via NestJS `@OnEvent` decorators, or by direct calls from other services.

## Architecture

```
apps/api/src/mail/
  mail.service.ts                   # Event listeners and email orchestration
  mail.module.ts                    # Module config (SMTP, Resend, templates)
  email-locale.ts                   # The languages an email can be written in
  email-texts.ts                    # Fills the sentences of an email in one language
  templates.ts                      # Template dir resolution + packaging checks
  types.ts                          # SendMailOptions interface
  providers/
    mailer.service.ts               # Multi-provider dispatch (SMTP, Resend, faker)
    faker-mailer.service.ts         # Development-only logger provider

apps/api/src/templates/
  signup-confirmation.hbs           # Account signup verification
  forgot-password.hbs               # Password reset link
  magic-link.hbs                    # Magic-link sign-in
  password-changed.hbs              # Password change confirmation
  welcome.hbs                       # Post-confirmation welcome email
  new-device-login.hbs              # New device login alert
  account-deletion.hbs              # Account deletion confirmation
  account-deleted.hbs               # Account deleted notice
  member-invitation.hbs             # Work collaboration invitation
  work-invitation-claim.hbs         # Tokenised Work invitation or ownership claim
  organization-invitation.hbs       # Organization invitation
  budget-alert.hbs                  # Budget threshold alert
  notification.hbs                  # Notification and trial-ending email
  texts/<locale>.json               # The sentences of every email, one file per language
```

## Mail Providers

The `MailerService` selects a provider based on `config.mail.provider()`:

| Provider   | Value       | Description                                                  |
| ---------- | ----------- | ------------------------------------------------------------ |
| **SMTP**   | `smtp`      | Standard SMTP transport via `@nestjs-modules/mailer`         |
| **Resend** | `resend`    | Resend API client, falls back to faker if API key is missing |
| **Faker**  | _(default)_ | Logs recipient and subject at debug level; sends nothing     |

`none` also selects the faker. Any value other than `resend` or `none` selects SMTP.

### SMTP Configuration

| Config Method                          | Environment Variable       | Description                                                          |
| -------------------------------------- | -------------------------- | -------------------------------------------------------------------- |
| `config.mail.smtpHost()`               | `SMTP_HOST`                | SMTP server hostname (default `127.0.0.1`)                           |
| `config.mail.smtpPort()`               | `SMTP_PORT`                | SMTP server port (default `587`)                                     |
| `config.mail.smtpSecure()`             | `SMTP_SECURE`              | Use TLS                                                              |
| `config.mail.smtpIgnoreTLS()`          | `SMTP_IGNORE_TLS`          | Do not use STARTTLS                                                  |
| `config.mail.smtpRejectUnauthorized()` | `SMTP_REJECT_UNAUTHORIZED` | `false` skips the relay's TLS certificate check (checked by default) |
| `config.mail.smtpUser()`               | `SMTP_USER`                | SMTP username                                                        |
| `config.mail.smtpPassword()`           | `SMTP_PASSWORD`            | SMTP password                                                        |
| `config.mail.from()`                   | `EMAIL_FROM`               | Default "From" address                                               |
| `config.mail.provider()`               | `MAILER_PROVIDER`          | `smtp`, `resend`, or omit                                            |

### Resend Configuration

| Config Method                    | Environment Variable | Description                                           |
| -------------------------------- | -------------------- | ----------------------------------------------------- |
| `config.mail.resend.apiKey()`    | `RESEND_APIKEY`      | Resend API key                                        |
| `config.mail.resend.emailFrom()` | `RESEND_EMAIL_FROM`  | Resend sender address (default: `config.mail.from()`) |

## Email Templates

Templates use Handlebars (`.hbs`). The SMTP provider renders them with inline CSS enabled and in strict mode, where a
variable missing from the context fails the send. All templates receive common branding context:

```typescript
{
  appName: string,       // Application name from config
  companyOwner: string,  // Company owner name
  platformWebsite: string, // Platform URL
  currentYear: number    // Current year for footer
}
```

They also receive `text` (the finished sentences of the email in one language), `lang` and `rtl`. See
[Languages](#languages).

### Available Templates

| Template                  | Event                         | Additional Context                                                                                                              |
| ------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `signup-confirmation`     | `UserCreatedEvent`            | `firstName`, `confirmationUrl`, `confirmationToken`                                                                             |
| `forgot-password`         | `UserForgotPasswordEvent`     | `firstName`, `resetUrl`, `resetToken`, `expiresIn`                                                                              |
| `password-changed`        | `UserPasswordChangedEvent`    | `firstName`, `changedAt`, `ipAddress`, `location`, `device`, `browser`, `secureAccountUrl`                                      |
| `welcome`                 | `UserConfirmedEvent`          | `firstName`, `dashboardUrl`                                                                                                     |
| `new-device-login`        | `UserNewDeviceLoginEvent`     | `firstName`, `loginTime`, `device`, `browser`, `location`, `ipAddress`, `verifyUrl`, `verifyToken`, `secureAccountUrl`          |
| `account-deletion`        | --                            | `firstName`, `deleteUrl`, `keepAccountUrl`, `expiresIn`                                                                         |
| `member-invitation`       | `MemberInvitedEvent`          | `inviteeName`, `inviterName`, `workName`, `roleName`, `workUrl`, `directoryName`, `directoryUrl`                                |
| `magic-link`              | `UserMagicLinkRequestedEvent` | `firstName`, `magicLinkUrl`, `expiresIn`                                                                                        |
| `work-invitation-claim`   | `WorkInvitationIssuedEvent`   | `workName`, `inviterName`, `roleName`, `claimUrl`, `expiresAtFormatted`, `isOwnerClaim`, `expectedProviderUsername`             |
| `organization-invitation` | --                            | `organizationName`, `inviterName`, `acceptUrl`, `recipientEmail`, `expiresAtFormatted`                                          |
| `budget-alert`            | --                            | `firstName`, `workName`, `scopeLabel`, `capability`, `periodLabel`, `settingsUrl`, and the threshold, spend and progress labels |
| `notification`            | --                            | `firstName`, `title`, `message`, `eventTitle`, `actionUrl`, `actionLabel`, `settingsUrl`                                        |
| `account-deleted`         | --                            | `deletedAt`, `workspaceDeleted`, `workspaceTransferred`, `worksDeleted`, `membershipsRemoved`, `subscriptionsCanceled`          |

A `--` event means a direct call: `organization-invitation` from `MailService.sendOrganizationInvitation()`,
`budget-alert` from `MailService.sendBudgetAlertEmail()`, `notification` from `MailService.sendNotificationEmail()` and
`MailService.sendTrialEndingEmail()`, and `account-deletion` and `account-deleted` from `AccountDeletionMailer`
(`apps/api/src/account-deletion/`).

## Languages

Every email is written in the language stored for the account it goes to (`users.locale`), one of the
[21 languages of the web app](../environment-variables.md). Arabic and Hebrew are written from right to left, and
dates, amounts and lengths of time follow the language.

The language is stored:

- when an account is created or signs in from the web app, which sends the language of the page in the `x-ever-locale`
  header. Another client may send the same header; one that sends none changes nothing.
- when a signed-in person picks another language in **Settings → Preferences** or in the language menu.
- with `locale` in [`PUT /api/auth/profile`](./authentication.md#profile).

| Case                                                   | Language of the email                                    |
| ------------------------------------------------------ | -------------------------------------------------------- |
| Password reset or sign-in link, no language stored yet | The language of the page that asked for it, else English |
| An invitation to an address that has an account        | The language of that account                             |
| An invitation to an address without an account         | English                                                  |
| No language stored, or one the web app does not have   | English                                                  |

The title and message of a notification come from the code that raises it and stay in English. Only the email around
them is translated.

## Event-Driven Delivery

The `MailService` subscribes to domain events using `@OnEvent()`:

```typescript
@OnEvent(UserCreatedEvent.EVENT_NAME)
async sendSignupConfirmation(data: UserCreatedEvent): Promise<void> {
  const locale = pickEmailLocale(data.user.locale);
  const written = this.writtenIn('signup-confirmation', locale, {
    firstName: data.user.username,
    confirmationUrl: data.confirmationUrl,
    confirmationToken: data.confirmationToken,
  });
  await this.mailerService.sendMail({
    to: data.user.email,
    subject: written.subject,
    template: 'signup-confirmation',
    context: written.context,
  });
}
```

All event handlers wrap their sends in try/catch blocks and log errors without throwing, ensuring email failures do not break the calling flow. `sendOrganizationInvitation()`, `sendNotificationEmail()` and the account-deletion link email throw on failure instead, so their callers can react.

## Template Packaging

The `.hbs` templates are **not** TypeScript, so they only reach the runtime
because `apps/api/nest-cli.json` lists them under `compilerOptions.assets`.
Two rules matter, and both were violated at once in the defect that made
every templated email fail in every environment:

- **Asset globs are relative to `sourceRoot`.** `"templates/**/*"` is
  correct; `"src/templates/**/*"` silently resolves to
  `apps/api/src/src/templates/**/*`, matches nothing and copies nothing —
  with no build error.
- **The runtime path must be relative to the compiled module, not to
  `process.cwd()`.** The container starts the process in `/app` with the app
  in `/app/dist`; a cwd-relative `src/templates` does not exist there. Both
  consumers now go through `TEMPLATES_DIR` in
  `apps/api/src/mail/templates.ts`, which resolves `<dirname>/../templates`
  and is therefore correct for `src/`, `dist/` and the image alike.

Three independent guards keep this from regressing: a Jest suite that renders
every template with the working directory moved elsewhere, a boot-time check
that logs `EMAIL TEMPLATES MISSING` and reports `email: degraded` on
`/api/health/ready`, and a `RUN` step in `.deploy/docker/api/Dockerfile` that
fails the image build unless every source template reached `dist/templates`.

## Adding a New Template

1. Create a `.hbs` file in `apps/api/src/templates/`. Its sentences come from `text`, its values from the context:

    ```handlebars
    <html lang='{{lang}}'{{#if rtl}} dir='rtl'{{/if}}>
    	<head><title>{{{text.title}}}</title></head>
    	<body>
    		<div class='container'{{#if rtl}} dir='rtl'{{/if}}>
    			<h1>{{{text.heading}}}</h1>
    			<a href='{{actionUrl}}'>{{{text.button}}}</a>
    			<p>{{{text.copyright}}}</p>
    		</div>
    	</body>
    </html>
    ```

    Then register its slug in `KNOWN_EMAIL_TEMPLATES`
    (`apps/api/src/mail/templates.ts`). `templates.spec.ts` asserts the list
    and the directory match in both directions, so an unregistered template
    fails the suite — that registry is what the boot-time check and the API
    Dockerfile's packaging gate compare against.

2. Add the slug to `TRANSLATED_EMAIL_TEMPLATES` (`apps/api/src/mail/email-texts.ts`) and a section with the same name
   to every file in `apps/api/src/templates/texts/`:

    ```json
    "my-new-template": {
    	"subject": "News from {appName}",
    	"heading": "Hello {firstName}",
    	"headingNoName": "Hello",
    	"button": "Open",
    	"copyright": "© {currentYear} {companyOwner} All rights reserved."
    }
    ```

    `subject` is the subject line and, unless there is a `title`, the page title. A sentence whose key ends in `NoName`
    is used when the person has no name. `email-texts.spec.ts` fails when a language misses a sentence, when a value in
    braces differs from the English one, and when a template uses a sentence that is not there.

3. Define a new event class in `apps/api/src/events/`.

4. Add an `@OnEvent()` handler in `MailService`:

    ```typescript
    @OnEvent(MyNewEvent.EVENT_NAME)
    async sendMyNewEmail(data: MyNewEvent): Promise<void> {
      const locale = pickEmailLocale(data.user.locale);
      const written = this.writtenIn('my-new-template', locale, {
        firstName: data.user.username,
        actionUrl: data.actionUrl,
      });
      await this.mailerService.sendMail({
        to: data.user.email,
        subject: written.subject,
        template: 'my-new-template',
        context: written.context,
      });
    }
    ```

5. Emit the event from your service:

    ```typescript
    this.eventEmitter.emit(MyNewEvent.EVENT_NAME, new MyNewEvent({ ... }));
    ```

## SendMailOptions

The `types.ts` file defines the `SendMailOptions` interface:

```typescript
interface SendMailOptions {
	to?: string | Address | Array<string | Address>;
	cc?: string | Address | Array<string | Address>;
	bcc?: string | Address | Array<string | Address>;
	replyTo?: string | Address | Array<string | Address>;
	inReplyTo?: string | Address;
	from?: string | Address;
	subject?: string;
	text?: string | Buffer;
	html?: string | Buffer;
	sender?: string | Address;
	raw?: string | Buffer;
	references?: string | string[];
	encoding?: string;
	date?: Date | string;
	context?: { [name: string]: any }; // Template variables
	transporterName?: string;
	template?: string; // Handlebars template name (without .hbs)
}
```

## Module Registration

```typescript
@Module({
	imports: [
		MailerModule.forRootAsync({
			useFactory: () => ({
				// `auth` is sent only when both SMTP_USER and SMTP_PASSWORD are set.
				transport: { host, port, secure, ignoreTLS, auth: { user, pass }, tls: { rejectUnauthorized } },
				defaults: { from: config.mail.from() },
				template: {
					// Resolved from the module's own location (see
					// `apps/api/src/mail/templates.ts`), NOT from
					// `process.cwd()`. In the container the process starts in
					// `/app` and the compiled app lives in `/app/dist`, so a
					// cwd-relative `src/templates` does not exist and every
					// templated email fails with ENOENT.
					dir: TEMPLATES_DIR,
					adapter: new HandlebarsAdapter(undefined, { inlineCssEnabled: true }),
					options: { strict: true }
				}
			})
		})
	],
	providers: [
		// `undefined` when RESEND_APIKEY is not set
		{ provide: 'RESEND_CLIENT', useFactory: () => (apiKey ? new Resend(apiKey) : undefined) },
		MailService,
		MailerService,
		FakerMailerService
	],
	exports: [MailService, MailerService]
})
export class MailModule {}
```
