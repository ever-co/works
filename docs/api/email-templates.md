---
id: email-templates
title: Email Templates Reference
sidebar_label: Email Templates
sidebar_position: 13
---

# Email Templates Reference

The Ever Works platform uses **Handlebars** (`.hbs`) templates for all transactional emails. These templates live in `apps/api/src/templates/` and are rendered by the `MailService`, mostly through the `@nestjs/event-emitter` event system. Some emails are sent by a direct method call instead (see the inventory below).

## Architecture Overview

```
User Action (e.g., signup)
  --> AuthService emits event (e.g., UserCreatedEvent)
    --> MailService listens via @OnEvent decorator
      --> MailerService renders .hbs template with context
        --> Email sent via configured provider (SMTP / Resend)
```

All templates share a consistent design system with a branded header, main content card, and footer section. They use the system font stack (`-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`) and a `#f8fafc` background color.

## Template Inventory

| Template File                 | Event Class                                                                                | Event Name                  | Trigger                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------ | --------------------------- | ------------------------------------------------------------------------ |
| `signup-confirmation.hbs`     | `UserCreatedEvent`                                                                         | `user.created`              | User registers a new account                                             |
| `forgot-password.hbs`         | `UserForgotPasswordEvent`                                                                  | `user.forgot_password`      | User requests password reset                                             |
| `password-changed.hbs`        | `UserPasswordChangedEvent`                                                                 | `user.password_changed`     | User successfully changes password                                       |
| `welcome.hbs`                 | `UserConfirmedEvent`                                                                       | `user.confirmed`            | User confirms email address                                              |
| `new-device-login.hbs`        | `UserNewDeviceLoginEvent`                                                                  | `user.new_device_login`     | Login detected from new device                                           |
| `account-deletion.hbs`        | `AccountDeletionMailer.sendDeletionLink()` (direct call)                                   | --                          | User requests account deletion                                           |
| `account-deleted.hbs`         | `AccountDeletionMailer.sendDeletedConfirmation()` (direct call)                            | --                          | Account has been deleted                                                 |
| `member-invitation.hbs`       | `MemberInvitedEvent`                                                                       | `work.member_invited`       | User is invited to a work                                                |
| `magic-link.hbs`              | `UserMagicLinkRequestedEvent`                                                              | `user.magic_link_requested` | User asks for a sign-in link                                             |
| `work-invitation-claim.hbs`   | `WorkInvitationIssuedEvent`                                                                | `work.invitation_issued`    | A work invitation or ownership claim link is issued to an email address  |
| `organization-invitation.hbs` | `MailService.sendOrganizationInvitation()` (direct call)                                   | --                          | User is invited to an organization                                       |
| `budget-alert.hbs`            | `MailService.sendBudgetAlertEmail()` (direct call)                                         | --                          | A budget reaches 75%, 90% or 100% of its cap, or goes into overage       |
| `notification.hbs`            | `MailService.sendNotificationEmail()`, `MailService.sendTrialEndingEmail()` (direct calls) | --                          | A notification goes to the email target, or a free trial is about to end |

## Global Context Variables

Every template receives these branding variables from the `getBrandingContext()` helper in `MailService` (the two account-deletion emails get the same four from `AccountDeletionMailer`):

| Variable          | Type     | Description                           |
| ----------------- | -------- | ------------------------------------- |
| `appName`         | `string` | Application name (e.g., "Ever Works") |
| `companyOwner`    | `string` | Company name for copyright            |
| `platformWebsite` | `string` | Platform marketing website URL        |
| `currentYear`     | `number` | Current year for copyright notice     |

Every template also receives its sentences, finished in the language of the email:

| Variable | Type                     | Description                                                            |
| -------- | ------------------------ | ---------------------------------------------------------------------- |
| `text`   | `Record<string, string>` | The sentences, with every value in them HTML-escaped, and `text.title` |
| `lang`   | `string`                 | The language, one of the 21 of the web app                             |
| `rtl`    | `boolean`                | `true` in Arabic and Hebrew                                            |

Which language an email is written in: [Languages](./mail.md#languages).

## Template Details

### 1. Signup Confirmation (`signup-confirmation.hbs`)

Sent when a new user registers. Contains an email verification link.

**Context Variables:**

| Variable            | Type     | Description              |
| ------------------- | -------- | ------------------------ |
| `firstName`         | `string` | User's display name      |
| `confirmationUrl`   | `string` | Email confirmation link  |
| `confirmationToken` | `string` | Confirmation token value |

**Handlebars Usage:**

```handlebars
<h2 class='title'>
	{{{text.heading}}}
</h2>
<a href='{{confirmationUrl}}' class='button'>
	{{{text.button}}}
</a>
```

The template includes a fallback plain-text link section for email clients that do not render buttons properly.

### 2. Forgot Password (`forgot-password.hbs`)

Sent when a user requests a password reset. Contains a time-limited reset link.

**Context Variables:**

| Variable     | Type     | Description                      |
| ------------ | -------- | -------------------------------- |
| `firstName`  | `string` | User's display name              |
| `resetUrl`   | `string` | Password reset link              |
| `resetToken` | `string` | Reset token value                |
| `expiresIn`  | `string` | Expiry duration (e.g., "1 hour") |

**Handlebars Usage:**

```handlebars
<p class='subtitle'>
	{{{text.intro}}}
</p>
```

### 3. Password Changed (`password-changed.hbs`)

Security notification sent after a successful password change. Includes device and location details.

**Context Variables:**

| Variable           | Type                | Description                   |
| ------------------ | ------------------- | ----------------------------- |
| `firstName`        | `string`            | User's display name           |
| `changedAt`        | `string`            | Formatted date/time of change |
| `ipAddress`        | `string`            | IP address of the requester   |
| `location`         | `string`            | Geographic location           |
| `device`           | `string`            | Device description            |
| `browser`          | `string` (optional) | Browser name                  |
| `secureAccountUrl` | `string`            | Link to secure the account    |

**Conditional Rendering:**

```handlebars
<strong>{{{text.deviceLabel}}}</strong>
{{device}}{{#if browser}}<br />
	<strong>{{{text.browserLabel}}}</strong>
	{{browser}}{{/if}}
```

### 4. Welcome (`welcome.hbs`)

Sent after a user confirms their email. Includes onboarding steps and a CTA to the dashboard.

**Context Variables:**

| Variable       | Type     | Description               |
| -------------- | -------- | ------------------------- |
| `firstName`    | `string` | User's display name       |
| `dashboardUrl` | `string` | Link to create first work |

The template displays a three-step getting-started guide:

1. Create your first work
2. Generate with AI
3. Deploy your work

### 5. New Device Login (`new-device-login.hbs`)

Security alert sent when a login is detected from a previously unseen device.

**Context Variables:**

| Variable           | Type     | Description                  |
| ------------------ | -------- | ---------------------------- |
| `firstName`        | `string` | User's display name          |
| `loginTime`        | `string` | Formatted login timestamp    |
| `device`           | `string` | Device name/type             |
| `browser`          | `string` | Browser name                 |
| `location`         | `string` | Geographic location          |
| `ipAddress`        | `string` | IP address                   |
| `verifyUrl`        | `string` | "Yes, this was me" link      |
| `verifyToken`      | `string` | Verification token           |
| `secureAccountUrl` | `string` | "No, secure my account" link |

This template uses two CTA buttons: a primary "Yes, this was me" button and a danger-styled "No, secure my account" button.

### 6. Account Deletion (`account-deletion.hbs`)

Sent when a user requests account deletion. Requires explicit confirmation before proceeding.

**Context Variables:**

| Variable         | Type     | Description                          |
| ---------------- | -------- | ------------------------------------ |
| `firstName`      | `string` | User's display name                  |
| `deleteUrl`      | `string` | Confirm deletion link                |
| `keepAccountUrl` | `string` | Cancel deletion link                 |
| `expiresIn`      | `string` | Expiry duration (e.g., "30 minutes") |

The template includes a prominent warning box listing what will be permanently deleted:

- All projects and data
- Profile and settings
- Access to platform services

### 7. Member Invitation (`member-invitation.hbs`)

Sent when a user is invited to collaborate on a work.

**Context Variables:**

| Variable        | Type     | Description                                      |
| --------------- | -------- | ------------------------------------------------ |
| `inviteeName`   | `string` | Invited user's name                              |
| `inviterName`   | `string` | Name of the person inviting                      |
| `workName`      | `string` | Name of the work                                 |
| `roleName`      | `string` | Assigned role (formatted)                        |
| `workUrl`       | `string` | Link to the work                                 |
| `directoryName` | `string` | Name of the work (the name the template renders) |
| `directoryUrl`  | `string` | Link to the work (the name the template renders) |

The template displays an info box with a table layout showing work name, assigned role (with a styled badge), and inviter name.

## Sentences

The templates hold the layout. The sentences are in `apps/api/src/templates/texts/<locale>.json`, with one section per template:

```json
"password-changed": {
	"subject": "Your {appName} password has been changed",
	"intro": "{firstName}, your {appName} password has been changed successfully.",
	"introNoName": "Your {appName} password has been changed successfully.",
	"copyright": "© {currentYear} {companyOwner} All rights reserved."
}
```

- `subject` is the subject line. It is also the page title, unless the section has a `title`.
- `{appName}` and the other names in braces are filled with the values of the email. A value that is missing stops the send.
- A sentence whose key ends in `NoName` takes the place of its twin when the person has no name.
- `roles`, `defaults`, `budget-alert-states` and `trial-ending` are not emails. They hold the names and states the code puts into one.

## Customizing Templates

To customize email templates:

1. Edit the `.hbs` file in `apps/api/src/templates/` for the layout, and the files in `apps/api/src/templates/texts/` for the words. `en.json` holds the English ones; a test fails when another language misses a sentence or a value
2. Maintain all existing context variables (removing a used variable will show `undefined`)
3. Keep the responsive layout (`max-width: 600px` container)
4. Use inline CSS styles (many email clients strip `<style>` tags from the body)
5. Test in the mail clients your recipients use before you ship a change

### Adding a New Template

1. Create a new `.hbs` file in `apps/api/src/templates/`
2. Define a new event class in `apps/api/src/events/index.ts`
3. Add an `@OnEvent` handler in `MailService`
4. Emit the event from the relevant service using `EventEmitter2`
5. Add the template name to `KNOWN_EMAIL_TEMPLATES` in `apps/api/src/mail/templates.ts`: a test fails when a `.hbs` file and that list disagree
6. Add the template name to `TRANSLATED_EMAIL_TEMPLATES` in `apps/api/src/mail/email-texts.ts`, and its sentences to every file in `apps/api/src/templates/texts/`

```typescript
// 1. Define the event
export class MyCustomEvent extends BaseUserEvent {
    static EVENT_NAME = 'user.custom_action';
    constructor(public user: User, public customUrl: string) {
        super();
    }
}

// 2. Handle in MailService
@OnEvent(MyCustomEvent.EVENT_NAME)
async sendCustomEmail(data: MyCustomEvent): Promise<void> {
    const locale = pickEmailLocale(data.user.locale);
    const written = this.writtenIn('my-custom-template', locale, {
        firstName: data.user.username,
        customUrl: data.customUrl,
    });
    await this.mailerService.sendMail({
        to: data.user.email,
        subject: written.subject,
        template: 'my-custom-template',
        context: written.context,
    });
}
```

## Email Provider Configuration

Templates are rendered and sent through the `MailerService`, which supports:

| Provider | Environment Variables                                                 |
| -------- | --------------------------------------------------------------------- |
| SMTP     | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` |
| Resend   | `RESEND_APIKEY`, `RESEND_EMAIL_FROM`                                  |

The active provider is selected via `MAILER_PROVIDER` and the sender address via `EMAIL_FROM`.

## Source Files

| File                                            | Purpose                                |
| ----------------------------------------------- | -------------------------------------- |
| `apps/api/src/templates/*.hbs`                  | Handlebars email templates             |
| `apps/api/src/templates/texts/*.json`           | The sentences, one file per language   |
| `apps/api/src/mail/email-texts.ts`              | Fills the sentences of an email        |
| `apps/api/src/mail/mail.service.ts`             | Event listeners and template rendering |
| `apps/api/src/events/index.ts`                  | Event class definitions                |
| `apps/api/src/mail/providers/mailer.service.ts` | Mail transport abstraction             |
