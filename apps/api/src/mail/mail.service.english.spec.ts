// The English e-mails, byte for byte: the subject line and the HTML each
// of them renders to through both ways of sending (the Resend path compiles the
// template itself; SMTP goes through the mailer's adapter, which inlines the CSS).
// The fixtures were rendered from develop before an e-mail could be sent in
// another language, so any change to the English output fails here. The wanted
// changes since: five footers no longer add a second dot after "Ever Co.", and
// Works has its capital in the mail about a deleted account.
// `UPDATE_MAIL_FIXTURES=1` rewrites them; only do that for a wanted English change.

const ORIGINAL_ENV = { ...process.env };
// The dates in these e-mails are written in the server's time zone.
process.env.TZ = 'UTC';

import * as fs from 'fs';
import * as path from 'path';
import Handlebars from 'handlebars';
import { HandlebarsAdapter } from '@nestjs-modules/mailer/adapters/handlebars.adapter';
import type { MailerOptions } from '@nestjs-modules/mailer';
import type { User, Work } from '@ever-works/agent/entities';
import { MailService } from './mail.service';
import { TEMPLATES_DIR, resolveTemplatePath } from './templates';
import { AccountDeletionMailer } from '../account-deletion/account-deletion.mailer';
import {
    MemberInvitedEvent,
    UserAccountDeletionEvent,
    UserConfirmedEvent,
    UserCreatedEvent,
    UserForgotPasswordEvent,
    UserMagicLinkRequestedEvent,
    UserNewDeviceLoginEvent,
    UserPasswordChangedEvent,
    WorkInvitationIssuedEvent,
} from '../events';
import type { MailerService } from './providers/mailer.service';
import type { SendMailOptions } from './types';

const FIXTURES_DIR = path.join(__dirname, '__fixtures__', 'english-mail');
const UPDATE = process.env.UPDATE_MAIL_FIXTURES === '1';

const NAMES = {
    named: 'Mara Lind',
    unnamed: null,
    markup: `<b>x</b> "Ma'ra" & co`,
} as const;
type NameCase = keyof typeof NAMES;

// A stored language must not change the English e-mail when it is English,
// missing or not one of ours.
const LOCALES = [undefined, null, 'en', 'xx'] as const;

const URL_WITH_QUERY = 'https://app.example.com/callback?token=abc123&next=/works';

function userWith(name: string | null, locale: string | null | undefined): User {
    const user = { id: 'user-1', email: 'mara.lind@example.com', username: name, locale };
    return user as unknown as User;
}

const OTHER_URL = 'https://app.example.com/settings/security?from=mail&step=2';
const AT = new Date('2026-12-23T09:30:00.000Z');
const WORK = { id: 'work-1', name: 'Harbor & Notes', slug: 'harbor-notes' } as unknown as Work;

type Send = (mailer: MailerService, user: User) => Promise<unknown>;

interface EnglishEmail {
    template: string;
    send: Send;
}

function mailService(mailer: MailerService): MailService {
    return new MailService(mailer);
}

function budgetAlert(threshold: '75' | '90' | '100' | 'overage', pluginId: string | null): Send {
    return (mailer, user) =>
        mailService(mailer).sendBudgetAlertEmail(user.email as string, user.username ?? 'there', {
            workName: WORK.name,
            scopeLabel: pluginId ? `plugin '${pluginId}'` : 'Work-wide',
            pluginId,
            capability: 'ai-provider',
            threshold,
            currentSpendCents: 7550,
            capCents: 10000,
            currency: 'usd',
            periodLabel: 'December 2026',
            settingsUrl: OTHER_URL,
            locale: user.locale,
        });
}

function notification(actionUrl: string | null): Send {
    return (mailer, user) =>
        mailService(mailer).sendNotificationEmail(user.email, user.username ?? 'there', {
            title: 'Build finished for Harbor & Notes',
            message: 'The site build of Harbor & Notes finished in 2 minutes.',
            eventTitle: 'Builds',
            actionUrl,
            actionLabel: actionUrl ? 'Open the build' : null,
            settingsPath: '/settings/notifications',
            locale: user.locale,
        });
}

const EMAILS: Record<string, EnglishEmail> = {
    'signup-confirmation': {
        template: 'signup-confirmation',
        send: (mailer, user) =>
            mailService(mailer).sendSignupConfirmation(
                new UserCreatedEvent(user, 'abc123', URL_WITH_QUERY),
            ),
    },
    'forgot-password': {
        template: 'forgot-password',
        send: (mailer, user) =>
            mailService(mailer).sendForgotPassword(
                new UserForgotPasswordEvent(user, 'abc123', URL_WITH_QUERY, '1 hour'),
            ),
    },
    'magic-link': {
        template: 'magic-link',
        send: (mailer, user) =>
            mailService(mailer).sendMagicLink(
                new UserMagicLinkRequestedEvent(user, 'abc123', URL_WITH_QUERY, '15 minutes'),
            ),
    },
    welcome: {
        template: 'welcome',
        send: (mailer, user) =>
            mailService(mailer).sendWelcomeEmail(new UserConfirmedEvent(user, URL_WITH_QUERY)),
    },
    'password-changed': {
        template: 'password-changed',
        send: (mailer, user) =>
            mailService(mailer).sendPasswordChanged(
                new UserPasswordChangedEvent(
                    user,
                    AT,
                    '203.0.113.7',
                    'Lisbon, Portugal',
                    'Mac',
                    'Firefox',
                    OTHER_URL,
                ),
            ),
    },
    'password-changed-bare': {
        template: 'password-changed',
        send: (mailer, user) =>
            mailService(mailer).sendPasswordChanged(new UserPasswordChangedEvent(user, AT)),
    },
    'new-device-login': {
        template: 'new-device-login',
        send: (mailer, user) =>
            mailService(mailer).sendNewDeviceAlert(
                new UserNewDeviceLoginEvent(
                    user,
                    AT,
                    'Mac',
                    'Firefox',
                    'Lisbon, Portugal',
                    '203.0.113.7',
                    'abc123',
                    URL_WITH_QUERY,
                    OTHER_URL,
                ),
            ),
    },
    'account-deletion': {
        template: 'account-deletion',
        send: (mailer, user) =>
            mailService(mailer).sendAccountDeletionConfirmation(
                new UserAccountDeletionEvent(user, 'abc123', URL_WITH_QUERY, OTHER_URL),
            ),
    },
    'account-deletion-link': {
        template: 'account-deletion',
        send: (mailer, user) =>
            new AccountDeletionMailer(mailer).sendDeletionLink({
                to: user.email as string,
                firstName: user.username,
                deleteUrl: URL_WITH_QUERY,
                keepAccountUrl: OTHER_URL,
                expiresInMinutes: 30,
                locale: user.locale,
            }),
    },
    'account-deleted': {
        template: 'account-deleted',
        send: (mailer, user) =>
            new AccountDeletionMailer(mailer).sendDeletedConfirmation({
                to: user.email as string,
                deletedAt: AT,
                summary: {
                    workspaceDeleted: true,
                    worksDeleted: 3,
                    membershipsRemoved: 2,
                    subscriptionsCanceled: 1,
                },
                locale: user.locale,
            }),
    },
    'account-deleted-transferred': {
        template: 'account-deleted',
        send: (mailer, user) =>
            new AccountDeletionMailer(mailer).sendDeletedConfirmation({
                to: user.email as string,
                deletedAt: AT,
                summary: { workspaceTransferred: true },
                locale: user.locale,
            }),
    },
    'member-invitation': {
        template: 'member-invitation',
        send: (mailer, user) =>
            mailService(mailer).sendMemberInvitation(
                new MemberInvitedEvent(user, user, WORK, 'editor', URL_WITH_QUERY),
            ),
    },
    'work-invitation-claim': {
        template: 'work-invitation-claim',
        send: (mailer, user) =>
            mailService(mailer).sendWorkInvitation(
                new WorkInvitationIssuedEvent(
                    user,
                    WORK,
                    'editor',
                    URL_WITH_QUERY,
                    user.email,
                    AT,
                    'mara-lind',
                    user.locale,
                ),
            ),
    },
    'work-invitation-claim-owner': {
        template: 'work-invitation-claim',
        send: (mailer, user) =>
            mailService(mailer).sendWorkInvitation(
                new WorkInvitationIssuedEvent(
                    user,
                    WORK,
                    'owner-claim',
                    URL_WITH_QUERY,
                    user.email,
                    AT,
                    null,
                    user.locale,
                ),
            ),
    },
    'organization-invitation': {
        template: 'organization-invitation',
        send: (mailer, user) =>
            mailService(mailer).sendOrganizationInvitation({
                recipientEmail: user.email as string,
                organizationName: 'Harbor & Co',
                inviterName: user.username,
                acceptUrl: URL_WITH_QUERY,
                expiresAt: AT,
                locale: user.locale,
            }),
    },
    'budget-alert-75': { template: 'budget-alert', send: budgetAlert('75', 'openai') },
    'budget-alert-90': { template: 'budget-alert', send: budgetAlert('90', null) },
    'budget-alert-100': { template: 'budget-alert', send: budgetAlert('100', null) },
    'budget-alert-overage': { template: 'budget-alert', send: budgetAlert('overage', 'openai') },
    notification: { template: 'notification', send: notification('/works/work-1/builds') },
    'notification-without-action': { template: 'notification', send: notification(null) },
    'trial-ending': {
        template: 'notification',
        send: (mailer, user) =>
            mailService(mailer).sendTrialEndingEmail(user.email, user.username ?? 'there', {
                planName: 'Pro',
                trialEnd: AT,
                lead: '7d',
                locale: user.locale,
            }),
    },
};

async function capture(email: string, user: User): Promise<SendMailOptions> {
    const sendMail = jest.fn().mockResolvedValue(undefined);
    await EMAILS[email].send({ sendMail } as unknown as MailerService, user);
    expect(sendMail).toHaveBeenCalledTimes(1);
    return sendMail.mock.calls[0][0];
}

function renderLikeResend(mail: SendMailOptions): string {
    const content = fs.readFileSync(resolveTemplatePath(mail.template), 'utf8');
    return Handlebars.compile(content)(mail.context || {});
}

function renderLikeSmtp(mail: SendMailOptions): Promise<string> {
    const adapter = new HandlebarsAdapter(undefined, { inlineCssEnabled: true });
    const message = { data: { template: mail.template, context: mail.context, html: '' } };
    const options: MailerOptions = { template: { dir: TEMPLATES_DIR, options: { strict: true } } };
    return new Promise((resolve, reject) => {
        const done = (error?: Error) => {
            if (error) {
                reject(error);
                return;
            }
            resolve(message.data.html);
        };
        adapter.compile(message, done, options);
    });
}

// Line ends come from the git checkout (a Windows checkout turns the templates and these
// fixtures into CRLF), never from the code, so both sides are compared with LF.
function withLf(text: string): string {
    return text.replace(/\r\n/g, '\n');
}

function expectFixture(name: string, actual: string): void {
    const file = path.join(FIXTURES_DIR, name);
    if (UPDATE) {
        fs.mkdirSync(FIXTURES_DIR, { recursive: true });
        fs.writeFileSync(file, withLf(actual), 'utf8');
        return;
    }
    expect(withLf(actual)).toBe(withLf(fs.readFileSync(file, 'utf8')));
}

describe('English e-mails stay byte for byte as they were', () => {
    beforeEach(() => {
        delete process.env.APP_NAME;
        delete process.env.NEXT_PUBLIC_APP_NAME;
        delete process.env.COMPANY_OWNER;
        delete process.env.NEXT_PUBLIC_COMPANY_OWNER;
        delete process.env.PLATFORM_WEBSITE;
        delete process.env.NEXT_PUBLIC_COMPANY_OWNER_WEBSITE;
        process.env.WEB_URL = 'https://app.example.com';
        jest.spyOn(Date.prototype, 'getFullYear').mockReturnValue(2026);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    afterAll(() => {
        process.env = ORIGINAL_ENV;
    });

    for (const email of Object.keys(EMAILS)) {
        it(`${email}: subject and both renderings`, async () => {
            for (const nameCase of Object.keys(NAMES) as NameCase[]) {
                for (const locale of LOCALES) {
                    const mail = await capture(email, userWith(NAMES[nameCase], locale));
                    expect(mail.template).toBe(EMAILS[email].template);
                    expectFixture(`${email}.${nameCase}.subject.txt`, mail.subject as string);
                    expectFixture(`${email}.${nameCase}.resend.html`, renderLikeResend(mail));
                    expectFixture(`${email}.${nameCase}.smtp.html`, await renderLikeSmtp(mail));
                }
            }
        });
    }
});
