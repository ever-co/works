import { Injectable, Logger } from '@nestjs/common';
import { config } from '../config/constants';
import { MailerService } from '../mail/providers/mailer.service';
import { DEFAULT_EMAIL_LOCALE, pickEmailLocale, type EmailLocale } from '../mail/email-locale';
import { lengthOfTime, writtenEmail } from '../mail/email-texts';
import type { AccountDeletionSummary } from '@ever-works/agent/entities';

/**
 * The two emails of self-serve account deletion. Every send passes
 * `redactRecipient`, so the mail log carries a hash handle, never the
 * address; and nothing here ever logs the link (it holds the raw token).
 */
@Injectable()
export class AccountDeletionMailer {
    private readonly logger = new Logger(AccountDeletionMailer.name);

    constructor(private readonly mailer: MailerService) {}

    /** The link email. Throws when the send fails, so the caller can retire the token. */
    async sendDeletionLink(input: {
        to: string;
        firstName: string | null;
        deleteUrl: string;
        keepAccountUrl: string;
        expiresInMinutes: number;
        /** The language stored for the account; none means English. */
        locale?: string | null;
    }): Promise<void> {
        const locale = pickEmailLocale(input.locale);
        const minutes = input.expiresInMinutes;
        const written = writtenEmail('account-deletion', locale, {
            ...this.branding(),
            firstName: input.firstName,
            deleteUrl: input.deleteUrl,
            keepAccountUrl: input.keepAccountUrl,
            expiresIn: lengthOfTime(locale, `${minutes} minutes`, minutes),
        });
        await this.mailer.sendMail(
            {
                to: input.to,
                subject: written.subject,
                template: 'account-deletion',
                context: written.context,
            },
            { strict: true, redactRecipient: true },
        );
    }

    /** "Your account was deleted". Best-effort: the deletion already happened. */
    async sendDeletedConfirmation(input: {
        to: string;
        deletedAt: Date;
        summary: AccountDeletionSummary;
        /** The language the account had before it was deleted; none means English. */
        locale?: string | null;
    }): Promise<boolean> {
        try {
            const locale = pickEmailLocale(input.locale);
            const written = writtenEmail('account-deleted', locale, {
                ...this.branding(),
                deletedAt: deletionDate(input.deletedAt, locale),
                worksDeleted: input.summary.worksDeleted ?? 0,
                membershipsRemoved: input.summary.membershipsRemoved ?? 0,
                subscriptionsCanceled: input.summary.subscriptionsCanceled ?? 0,
            });
            await this.mailer.sendMail(
                {
                    to: input.to,
                    subject: written.subject,
                    template: 'account-deleted',
                    context: {
                        ...written.context,
                        workspaceDeleted: input.summary.workspaceDeleted === true,
                        workspaceTransferred: input.summary.workspaceTransferred === true,
                    },
                },
                { redactRecipient: true },
            );
            return true;
        } catch (error) {
            this.logger.warn(
                `account-deletion: the "account deleted" email could not be sent (${
                    error instanceof Error ? error.name : 'error'
                })`,
            );
            return false;
        }
    }

    private branding() {
        return {
            appName: config.branding.appName(),
            companyOwner: config.branding.companyOwner(),
            platformWebsite: config.branding.platformWebsite(),
            currentYear: new Date().getFullYear(),
        };
    }
}

/** English keeps the date line it always had; another language writes the moment its own way, in UTC. */
function deletionDate(date: Date, locale: EmailLocale): string {
    if (locale === DEFAULT_EMAIL_LOCALE) {
        return date.toUTCString();
    }
    return new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
        timeZoneName: 'short',
    }).format(date);
}
