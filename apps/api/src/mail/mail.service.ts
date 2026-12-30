import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { shownShareOfCap } from '@ever-works/contracts';
import { config } from '../config/constants';
import { MailerService } from './providers/mailer.service';
import {
    UserAccountDeletionEvent,
    UserForgotPasswordEvent,
    UserMagicLinkRequestedEvent,
    UserNewDeviceLoginEvent,
    UserPasswordChangedEvent,
    UserCreatedEvent,
    UserConfirmedEvent,
    MemberInvitedEvent,
    WorkInvitationIssuedEvent,
} from '../events';
import { stripHtmlTags as stripTagsToText } from '../common/strip-html-tags';
import {
    DEFAULT_EMAIL_LOCALE,
    intlLocaleOf,
    isRightToLeft,
    pickEmailLocale,
    type EmailLocale,
} from './email-locale';
import {
    emailPhrase,
    formatPercent,
    hasEmailPhrase,
    lengthOfTime,
    withOwnSentence,
    writtenEmail,
    type EmailTextOptions,
    type TextValues,
    type TranslatedEmailTemplate,
    type WrittenEmail,
} from './email-texts';

const OWNER_CLAIM_ROLE = 'owner-claim';

/** The account e-mails keep the person's address out of every log line. */
const PERSONAL_MAIL = { redactRecipient: true };

type BudgetThreshold = '75' | '90' | '100' | 'overage';

/** The budget-alert-states sentences that say how far the spending went. */
const BUDGET_HEADINGS: Record<BudgetThreshold, string> = {
    '75': 'heading75',
    '90': 'heading90',
    '100': 'heading100',
    overage: 'headingOverage',
};
/** The notification e-mail sets the event its reason names in bold, in every language. */
const NOTIFICATION_TEXT: EmailTextOptions = { strong: ['eventTitle'] };

const BUDGET_SUBTITLES: Record<BudgetThreshold, string> = {
    '75': 'subtitleUsed',
    '90': 'subtitleUsed',
    '100': 'subtitle100',
    overage: 'subtitleOverage',
};

/** How long a link lasts when the event does not say it in minutes, as in the English default. */
const PASSWORD_RESET_DEFAULT_MINUTES = 60;
const MAGIC_LINK_DEFAULT_MINUTES = 15;
const ACCOUNT_DELETION_DEFAULT_MINUTES = 24 * 60;

@Injectable()
export class MailService {
    private readonly logger = new Logger(MailService.name);

    constructor(private readonly mailerService: MailerService) {}

    /**
     * EW-P4-3 — whether platform mail is really delivered (not only logged by
     * the development faker). See `MailerService.canDeliver`.
     */
    canDeliver(): boolean {
        return typeof this.mailerService.canDeliver === 'function'
            ? this.mailerService.canDeliver()
            : true;
    }

    /**
     * EW-617 G2: anonymous users have no email and must never receive
     * transactional mail. All mail handlers early-return when the recipient
     * has no email; in practice they shouldn't fire for anon users at all
     * (we don't emit UserCreated/UserConfirmed/etc. for them) but the guard
     * keeps the type-system honest and prevents accidental sends.
     */
    private requireEmail(email: string | null, context: string): string | null {
        if (!email) {
            this.logger.debug(`Skipping ${context}: recipient has no email (anonymous user?)`);
            return null;
        }
        return email;
    }

    /**
     * Get branding context for email templates
     */
    /**
     * Invitation to join an Organization.
     *
     * 🛑 The `acceptUrl` carries the RAW token. That is the only place the
     * token ever appears — the database holds `sha256(token)` and no API
     * response returns it. So this method must never log `data`, and the
     * catch below deliberately logs the recipient and the error only.
     *
     * Unlike `sendWorkInvitation`, there is no null-recipient early return:
     * `OrganizationInvitation.email` is NOT NULL precisely so that an
     * unreachable invitation cannot be represented. If this is ever called
     * without one, that is a bug worth surfacing rather than swallowing.
     */
    async sendOrganizationInvitation(data: {
        recipientEmail: string;
        organizationName: string;
        /** None: "A teammate", in the e-mail's language. */
        inviterName: string | null;
        acceptUrl: string;
        expiresAt: Date;
        /** The language stored for the account at the invited address; none means English. */
        locale?: string | null;
    }): Promise<void> {
        try {
            const locale = pickEmailLocale(data.locale);
            const inviterName = data.inviterName ?? emailPhrase('defaults', 'inviter', locale);
            const written = this.writtenIn(
                'organization-invitation',
                locale,
                {
                    organizationName: data.organizationName,
                    inviterName,
                    acceptUrl: data.acceptUrl,
                    recipientEmail: data.recipientEmail,
                    expiresAtFormatted: this.formatDateTime(data.expiresAt, locale),
                },
                { strong: ['organizationName', 'recipientEmail'] },
            );
            await this.mailerService.sendMail(
                {
                    to: data.recipientEmail,
                    subject: written.subject,
                    template: 'organization-invitation',
                    context: written.context,
                },
                PERSONAL_MAIL,
            );
        } catch (error) {
            // Never interpolate `data` — it holds the raw token.
            this.logger.error(
                'Failed to send an organization invitation',
                error instanceof Error ? error.stack : String(error),
            );
            throw error;
        }
    }

    private getBrandingContext() {
        return {
            appName: config.branding.appName(),
            companyOwner: config.branding.companyOwner(),
            platformWebsite: config.branding.platformWebsite(),
            currentYear: new Date().getFullYear(),
        };
    }

    /** The subject and the template values of an e-mail whose sentences are translated. */
    private writtenIn(
        template: TranslatedEmailTemplate,
        locale: EmailLocale,
        values: TextValues,
        options: EmailTextOptions = {},
    ): WrittenEmail {
        return writtenEmail(template, locale, { ...this.getBrandingContext(), ...values }, options);
    }

    /**
     * Send signup confirmation email
     */
    @OnEvent(UserCreatedEvent.EVENT_NAME)
    async sendSignupConfirmation(data: UserCreatedEvent): Promise<void> {
        try {
            const recipient = this.requireEmail(data.user.email, 'mail to user');
            if (!recipient) {
                return;
            }
            const locale = pickEmailLocale(data.user.locale);
            const written = this.writtenIn('signup-confirmation', locale, {
                firstName: data.user.username,
                confirmationUrl: data.confirmationUrl,
                confirmationToken: data.confirmationToken,
            });
            await this.mailerService.sendMail(
                {
                    to: recipient,
                    subject: written.subject,
                    template: 'signup-confirmation',
                    context: written.context,
                },
                PERSONAL_MAIL,
            );
        } catch (error) {
            this.logger.error(
                `Failed to send signup confirmation to user ${data.user.id}`,
                error?.stack ?? error,
            );
        }
    }

    /**
     * Send forgot password email
     */
    @OnEvent(UserForgotPasswordEvent.EVENT_NAME)
    async sendForgotPassword(data: UserForgotPasswordEvent): Promise<void> {
        try {
            const recipient = this.requireEmail(data.user.email, 'mail to user');
            if (!recipient) {
                return;
            }
            // Someone who lost their password may have no language stored yet: the page
            // they asked from decides then.
            const locale = pickEmailLocale(data.user.locale, data.requestLocale);
            const expiresIn = lengthOfTime(
                locale,
                data.expiresIn || '1 hour',
                data.expiresInMinutes ?? PASSWORD_RESET_DEFAULT_MINUTES,
            );
            const written = this.writtenIn('forgot-password', locale, {
                firstName: data.user.username,
                resetUrl: data.resetUrl,
                resetToken: data.resetToken,
                expiresIn,
            });
            await this.mailerService.sendMail(
                {
                    to: recipient,
                    subject: written.subject,
                    template: 'forgot-password',
                    context: written.context,
                },
                PERSONAL_MAIL,
            );
        } catch (error) {
            this.logger.error(
                `Failed to send forgot-password email to user ${data.user.id}`,
                error?.stack ?? error,
            );
        }
    }

    /**
     * 1f — Send the magic-link login email. The raw token is embedded
     * in the URL only; we do not include it as a separate field so
     * forwarded emails (e.g. captured by an MTA) don't have the raw
     * token in plaintext alongside the URL. The 'magic-link' template
     * key falls back to 'forgot-password' if not yet authored, since
     * both flows are conceptually identical from a templating angle.
     */
    @OnEvent(UserMagicLinkRequestedEvent.EVENT_NAME)
    async sendMagicLink(data: UserMagicLinkRequestedEvent): Promise<void> {
        try {
            const recipient = this.requireEmail(data.user.email, 'mail to user');
            if (!recipient) {
                return;
            }
            const locale = pickEmailLocale(data.user.locale, data.requestLocale);
            const expiresIn = lengthOfTime(
                locale,
                data.expiresIn || '15 minutes',
                data.expiresInMinutes ?? MAGIC_LINK_DEFAULT_MINUTES,
            );
            const written = this.writtenIn('magic-link', locale, {
                firstName: data.user.username,
                magicLinkUrl: data.magicLinkUrl,
                expiresIn,
            });
            await this.mailerService.sendMail(
                {
                    to: recipient,
                    subject: written.subject,
                    template: 'magic-link',
                    context: written.context,
                },
                PERSONAL_MAIL,
            );
        } catch (error) {
            this.logger.error(
                `Failed to send magic-link email to user ${data.user.id}`,
                error?.stack ?? error,
            );
        }
    }

    /**
     * Send password changed confirmation email
     */
    @OnEvent(UserPasswordChangedEvent.EVENT_NAME)
    async sendPasswordChanged(data: UserPasswordChangedEvent): Promise<void> {
        try {
            const recipient = this.requireEmail(data.user.email, 'mail to user');
            if (!recipient) {
                return;
            }
            // The language stored for the account, also when the change was made from a
            // page shown in another one.
            const locale = pickEmailLocale(data.user.locale);
            const written = this.writtenIn('password-changed', locale, {
                firstName: data.user.username,
                changedAt: this.formatDateTime(data.changedAt, locale),
                // Security: strip HTML tags from header-derived fields before
                // passing them into the Handlebars context (defence-in-depth).
                ipAddress: this.stripHtmlTags(data.ipAddress),
                location: this.stripHtmlTags(data.location),
                device: this.stripHtmlTags(data.device),
                browser: this.stripHtmlTags(data.browser),
                secureAccountUrl: data.secureAccountUrl,
            });
            await this.mailerService.sendMail(
                {
                    to: recipient,
                    subject: written.subject,
                    template: 'password-changed',
                    context: written.context,
                },
                PERSONAL_MAIL,
            );
        } catch (error) {
            this.logger.error(
                `Failed to send password-changed email to user ${data.user.id}`,
                error?.stack ?? error,
            );
        }
    }

    /**
     * Send welcome email after account confirmation
     */
    @OnEvent(UserConfirmedEvent.EVENT_NAME)
    async sendWelcomeEmail(data: UserConfirmedEvent): Promise<void> {
        try {
            const dashboardUrl = data.dashboardUrl || `${config.webAppUrl()}/works/new`;

            const recipient = this.requireEmail(data.user.email, 'mail to user');
            if (!recipient) {
                return;
            }
            const locale = pickEmailLocale(data.user.locale);
            const written = this.writtenIn('welcome', locale, {
                firstName: data.user.username,
                dashboardUrl,
            });
            await this.mailerService.sendMail(
                {
                    to: recipient,
                    subject: written.subject,
                    template: 'welcome',
                    context: written.context,
                },
                PERSONAL_MAIL,
            );
        } catch (error) {
            this.logger.error(
                `Failed to send welcome email to user ${data.user.id}`,
                error?.stack ?? error,
            );
        }
    }

    /**
     * Send new device login alert
     */
    @OnEvent(UserNewDeviceLoginEvent.EVENT_NAME)
    async sendNewDeviceAlert(data: UserNewDeviceLoginEvent): Promise<void> {
        try {
            const recipient = this.requireEmail(data.user.email, 'mail to user');
            if (!recipient) {
                return;
            }
            const locale = pickEmailLocale(data.user.locale);
            const written = this.writtenIn('new-device-login', locale, {
                firstName: data.user.username,
                loginTime: this.formatDateTime(data.loginTime, locale),
                // Security: strip HTML tags from header-derived fields before
                // passing them into the Handlebars context (defence-in-depth).
                device: this.stripHtmlTags(data.device),
                browser: this.stripHtmlTags(data.browser),
                location: this.stripHtmlTags(data.location),
                ipAddress: this.stripHtmlTags(data.ipAddress),
                verifyUrl: data.verifyUrl,
                verifyToken: data.verifyToken,
                secureAccountUrl: data.secureAccountUrl,
            });
            await this.mailerService.sendMail(
                {
                    to: recipient,
                    subject: written.subject,
                    template: 'new-device-login',
                    context: written.context,
                },
                PERSONAL_MAIL,
            );
        } catch (error) {
            this.logger.error(
                `Failed to send new-device-login email to user ${data.user.id}`,
                error?.stack ?? error,
            );
        }
    }

    /**
     * Send account deletion confirmation email
     */
    @OnEvent(UserAccountDeletionEvent.EVENT_NAME)
    async sendAccountDeletionConfirmation(data: UserAccountDeletionEvent): Promise<void> {
        try {
            const recipient = this.requireEmail(data.user.email, 'mail to user');
            if (!recipient) {
                return;
            }
            const locale = pickEmailLocale(data.user.locale);
            // A length the event names is kept as it came; the default one is written in the language.
            let expiresIn = lengthOfTime(locale, '24 hours', ACCOUNT_DELETION_DEFAULT_MINUTES);
            if (data.expiresIn) {
                expiresIn = data.expiresIn;
            }
            const written = this.writtenIn(
                'account-deletion',
                locale,
                {
                    firstName: data.user.username,
                    deleteUrl: data.deleteUrl,
                    deleteToken: data.deleteToken,
                    keepAccountUrl: data.keepAccountUrl,
                    expiresIn,
                },
                // This sender's subject line has always been the page title.
                { subject: 'title' },
            );
            await this.mailerService.sendMail(
                {
                    to: recipient,
                    subject: written.subject,
                    template: 'account-deletion',
                    context: written.context,
                },
                PERSONAL_MAIL,
            );
        } catch (error) {
            this.logger.error(
                `Failed to send account-deletion email to user ${data.user.id}`,
                error?.stack ?? error,
            );
        }
    }

    /**
     * Send member invitation email
     */
    @OnEvent(MemberInvitedEvent.EVENT_NAME)
    async sendMemberInvitation(data: MemberInvitedEvent): Promise<void> {
        try {
            const locale = pickEmailLocale(data.invitee.locale);
            const written = this.writtenIn('member-invitation', locale, {
                inviteeName: data.invitee.username,
                // An inviter without a name showed as nothing, and still does.
                inviterName: data.inviter.username ?? '',
                // The member-invitation template renders {{directoryName}}/
                // {{directoryUrl}} (legacy naming for the invited Work). The
                // context previously passed workName/workUrl, leaving those
                // template vars undefined — and with Handlebars strict mode
                // (mail.module.ts) that THROWS, so the invitation email
                // silently failed to send. Provide both names.
                workName: data.work.name,
                workUrl: data.workUrl,
                directoryName: data.work.name,
                directoryUrl: data.workUrl,
                roleName: this.roleName(data.role, locale),
            });
            await this.mailerService.sendMail(
                {
                    to: data.invitee.email,
                    subject: written.subject,
                    template: 'member-invitation',
                    context: written.context,
                },
                PERSONAL_MAIL,
            );
        } catch (error) {
            this.logger.error(
                `Failed to send member-invitation email to user ${data.invitee.id}`,
                error?.stack ?? error,
            );
        }
    }

    /**
     * Send tokenised work-invitation email (EW-600 claim flow). Skipped
     * when no recipient email — operator copies the claim URL manually.
     */
    @OnEvent(WorkInvitationIssuedEvent.EVENT_NAME)
    async sendWorkInvitation(data: WorkInvitationIssuedEvent): Promise<void> {
        if (!data.recipientEmail) {
            return;
        }
        try {
            const isOwnerClaim = data.role === OWNER_CLAIM_ROLE;
            const locale = pickEmailLocale(data.recipientLocale);
            let subject = 'subject';
            if (isOwnerClaim) {
                subject = 'subjectOwner';
            }
            const written = this.writtenIn(
                'work-invitation-claim',
                locale,
                {
                    workName: data.work.name,
                    // An inviter without a name showed as nothing, and still does.
                    inviterName: data.inviter.username ?? '',
                    roleName: this.roleName(data.role, locale),
                    claimUrl: data.claimUrl,
                    expiresAtFormatted: this.formatDateTime(data.expiresAt, locale),
                    expectedProviderUsername: data.expectedProviderUsername,
                },
                { subject },
            );
            await this.mailerService.sendMail(
                {
                    to: data.recipientEmail,
                    subject: written.subject,
                    template: 'work-invitation-claim',
                    context: { ...written.context, isOwnerClaim },
                },
                PERSONAL_MAIL,
            );
        } catch (error) {
            this.logger.error(
                `Failed to send work-invitation email for work ${data.work.id}`,
                error?.stack ?? error,
            );
        }
    }

    /**
     * EW-602 — send a budget threshold alert email. Non-event entrypoint:
     * the BudgetAlertHandler in apps/api/src/budgets/ does the event
     * subscription and user resolution, then calls this with already-
     * normalised display values. Keeps MailService focused on sending.
     */
    async sendBudgetAlertEmail(
        toEmail: string,
        recipientName: string,
        context: {
            workName: string;
            scopeLabel: string;
            pluginId?: string | null;
            capability: string;
            threshold: '75' | '90' | '100' | 'overage';
            currentSpendCents: number;
            capCents: number;
            currency: string;
            periodLabel: string;
            settingsUrl: string;
            /** The language stored for the recipient's account; none means English. */
            locale?: string | null;
        },
    ): Promise<void> {
        try {
            const recipient = this.requireEmail(toEmail, 'budget alert');
            if (!recipient) {
                return;
            }

            const locale = pickEmailLocale(context.locale);
            const percent = shownShareOfCap(context.currentSpendCents, context.capCents);
            const isError = context.threshold === '100' || context.threshold === 'overage';
            const thresholdIcon = isError ? '⛔' : '⚠️';
            let guidance = 'guidance';
            let subject = 'subject';
            if (isError) {
                guidance = 'guidanceCapReached';
                subject = 'subjectCapReached';
            }
            const progressColor =
                percent >= 100 ? '#ef4444' : percent >= 90 ? '#f59e0b' : '#3b82f6';
            const formatCents = (cents: number): string => {
                const dollars = cents / 100;
                const amount = new Intl.NumberFormat(intlLocaleOf(locale), {
                    style: 'currency',
                    currency: context.currency.toUpperCase(),
                    maximumFractionDigits: 2,
                }).format(dollars);
                if (isRightToLeft(locale)) {
                    // A right-to-left line shows "US$" as "$US" unless a mark ends the amount.
                    return `${amount}\u200e`;
                }
                return amount;
            };

            const heading = BUDGET_HEADINGS[context.threshold];
            const subtitle = BUDGET_SUBTITLES[context.threshold];
            const percentLabel = formatPercent(locale, percent);
            const written = this.writtenIn(
                'budget-alert',
                locale,
                {
                    firstName: recipientName,
                    workName: context.workName,
                    threshold: context.threshold,
                    scopeLabel: context.scopeLabel,
                    pluginId: context.pluginId,
                    capability: context.capability,
                    thresholdIcon,
                    thresholdTitle: emailPhrase('budget-alert-states', heading, locale),
                    thresholdSubtitle: emailPhrase('budget-alert-states', subtitle, locale, {
                        percent: percentLabel,
                    }),
                    spentLabel: formatCents(context.currentSpendCents),
                    capLabel: formatCents(context.capCents),
                    percentLabel,
                    progressWidth: `${Math.min(100, percent)}%`,
                    progressColor,
                    periodLabel: context.periodLabel,
                    actionGuidance: emailPhrase('budget-alert-states', guidance, locale),
                    settingsUrl: context.settingsUrl,
                },
                { subject },
            );
            await this.mailerService.sendMail(
                {
                    to: recipient,
                    subject: written.subject,
                    template: 'budget-alert',
                    context: written.context,
                },
                PERSONAL_MAIL,
            );
        } catch (error) {
            this.logger.error(
                `Failed to send budget-alert email (threshold ${context.threshold})`,
                error?.stack ?? error,
            );
        }
    }

    /**
     * Trial-ending reminder (2026-10 repricing: 90-day Cloud trial) — sent 7 days and ~3 days
     * before the trial ends, once each (deduplicated upstream by `TrialReminderService`).
     *
     * Transactional, like an invoice: it is not gated by notification preferences, because it
     * announces a charge. Rides the shared `notification` template so it carries the same
     * branding as every other account email. Never throws: a failed send is logged and the
     * in-app reminder (written upstream) still stands.
     */
    async sendTrialEndingEmail(
        toEmail: string | null,
        recipientName: string,
        context: {
            planName: string;
            trialEnd: Date;
            lead: '7d' | '3d';
            /** The language stored for the recipient's account; none means English. */
            locale?: string | null;
        },
    ): Promise<boolean> {
        const recipient = this.requireEmail(toEmail, 'trial-ending reminder');
        if (!recipient) {
            return false;
        }
        try {
            const locale = pickEmailLocale(context.locale);
            const webAppUrl = config.webAppUrl().replace(/\/+$/, '');
            const planName =
                this.stripHtmlTags(context.planName) ||
                emailPhrase('trial-ending', 'paidPlan', locale);
            const date = new Intl.DateTimeFormat(intlLocaleOf(locale), {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
                timeZone: 'UTC',
            }).format(context.trialEnd);
            const title = emailPhrase('trial-ending', 'title', locale, { date });
            const written = this.writtenIn(
                'notification',
                locale,
                {
                    firstName: recipientName,
                    title,
                    subjectTitle: title,
                    message: emailPhrase('trial-ending', 'message', locale, { planName, date }),
                    eventTitle: emailPhrase('trial-ending', 'eventTitle', locale),
                    actionUrl: toWebAppLink(webAppUrl, '/settings/billing'),
                    actionLabel: emailPhrase('trial-ending', 'action', locale),
                    settingsUrl: toWebAppLink(webAppUrl, '/settings/billing') ?? webAppUrl,
                },
                NOTIFICATION_TEXT,
            );
            await this.mailerService.sendMail(
                {
                    to: recipient,
                    subject: written.subject,
                    template: 'notification',
                    context: written.context,
                },
                PERSONAL_MAIL,
            );
            return true;
        } catch (error) {
            this.logger.error(
                `Failed to send trial-ending reminder (${context.lead})`,
                (error as Error)?.stack ?? error,
            );
            return false;
        }
    }

    /**
     * Attention controls (AW-13) — one notification email to the account's
     * own address, for the built-in `email` delivery target of the
     * notification matrix.
     *
     * Unlike the other senders here this one THROWS on failure: it runs under
     * the notification delivery retry policy, which can only retry an attempt
     * that fails loudly. Returns false (sending nothing) when the recipient
     * has no address.
     *
     * The message and title come from notification producers, which already
     * sanitise and secret-redact them before storage; Handlebars double-brace
     * output escapes them again. `actionUrl` is a relative in-app path and is
     * joined onto the web app origin here, so an email never links elsewhere.
     */
    async sendNotificationEmail(
        toEmail: string | null,
        recipientName: string,
        context: {
            title: string;
            message: string;
            eventTitle: string;
            actionUrl?: string | null;
            actionLabel?: string | null;
            settingsPath: string;
            /**
             * Replaces the "You get this because {eventTitle} is on for Email." line, for
             * an email that no switch causes. Plain text, already in the recipient's language.
             */
            reason?: string;
            /**
             * The language stored for the recipient's account; none means English. Only the
             * e-mail around them is translated: title and message come from their producer.
             */
            locale?: string | null;
        },
        // EW-P4-3 — `strict`: throw when the provider refuses the email (see
        // `MailerService.sendMail`). Off for every existing caller.
        options: { strict?: boolean } = {},
    ): Promise<boolean> {
        const recipient = this.requireEmail(toEmail, 'notification email');
        if (!recipient) {
            return false;
        }
        const locale = pickEmailLocale(context.locale);
        const webAppUrl = config.webAppUrl().replace(/\/+$/, '');
        const actionUrl = toWebAppLink(webAppUrl, context.actionUrl);
        const actionLabel =
            context.actionLabel || emailPhrase('defaults', 'notificationAction', locale);
        const written = this.writtenIn(
            'notification',
            locale,
            {
                firstName: recipientName,
                title: context.title,
                subjectTitle: this.stripHtmlTags(context.title),
                message: context.message,
                eventTitle: context.eventTitle,
                actionUrl,
                actionLabel,
                settingsUrl: toWebAppLink(webAppUrl, context.settingsPath) ?? webAppUrl,
            },
            NOTIFICATION_TEXT,
        );
        const mailContext = context.reason
            ? withOwnSentence(written, 'reason', context.reason)
            : written.context;
        const mail = {
            to: recipient,
            subject: written.subject,
            template: 'notification',
            context: mailContext,
        };
        if (options.strict) {
            await this.mailerService.sendMail(mail, { ...PERSONAL_MAIL, strict: true });
        } else {
            await this.mailerService.sendMail(mail, PERSONAL_MAIL);
        }
        return true;
    }

    /**
     * Security: strip HTML tags from a value derived from untrusted HTTP
     * request headers (User-Agent, X-Forwarded-For, geo-lookup strings)
     * before placing it in a Handlebars email context.  Handlebars
     * double-brace syntax (`{{ }}`) HTML-escapes its output, so the risk
     * with current templates is low, but sanitising here provides
     * defence-in-depth against any future template that uses triple-brace
     * (`{{{ }}}`) unescaped output.  The regex matches the house-style
     * pattern used in agent-template-catalog.service.ts.
     */
    private stripHtmlTags(value: string | null | undefined): string {
        if (!value) {
            return '';
        }
        // Until stable, then stray openers: see `common/strip-html-tags.ts`.
        return stripTagsToText(value);
    }

    /** The role on the badge: in the e-mail's language when the texts name it, else as it came. */
    private roleName(role: string, locale: EmailLocale): string {
        const key = role.toLowerCase();
        if (hasEmailPhrase('roles', key)) {
            return emailPhrase('roles', key, locale);
        }
        return this.formatRoleName(role);
    }

    /**
     * Helper method to format role name for display
     */
    private formatRoleName(role: string): string {
        return role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();
    }

    /**
     * Helper method to format date/time consistently
     */
    private formatDateTime(date: Date, locale: EmailLocale = DEFAULT_EMAIL_LOCALE): string {
        return new Intl.DateTimeFormat(intlLocaleOf(locale), {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            timeZoneName: 'short',
        }).format(date);
    }
}

/**
 * Join a relative in-app path onto the web app origin. Anything that is not a
 * single-leading-slash path (an absolute URL, a protocol-relative `//host`, a
 * backslash-obfuscated `/\host`) is refused and yields null, so a notification
 * email can only ever link back into the product.
 */
export function toWebAppLink(webAppUrl: string, path: string | null | undefined): string | null {
    if (!path) return null;
    const trimmed = path.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
        return null;
    }
    return `${webAppUrl.replace(/\/+$/, '')}${trimmed}`;
}
