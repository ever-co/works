const ORIGINAL_ENV = { ...process.env };

import * as fs from 'fs';
import Handlebars from 'handlebars';
import type { User, Work } from '@ever-works/agent/entities';
import { MailService } from './mail.service';
import { AccountDeletionMailer } from '../account-deletion/account-deletion.mailer';
import { resolveTemplatePath } from './templates';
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

const LINK = 'https://app.example.com/callback?token=abc123';

function person(locale: string | null, username: string | null = 'Mara Lind'): User {
    const user = { id: 'user-7', email: 'mara.lind@example.com', username, locale };
    return user as unknown as User;
}

function render(mail: SendMailOptions): string {
    const content = fs.readFileSync(resolveTemplatePath(mail.template), 'utf8');
    return Handlebars.compile(content, { strict: true })(mail.context || {});
}

describe('MailService: the account e-mails in the language of the person', () => {
    let sendMail: jest.Mock;
    let service: MailService;

    beforeEach(() => {
        delete process.env.APP_NAME;
        delete process.env.NEXT_PUBLIC_APP_NAME;
        delete process.env.COMPANY_OWNER;
        delete process.env.NEXT_PUBLIC_COMPANY_OWNER;
        process.env.WEB_URL = 'https://app.example.com';
        sendMail = jest.fn().mockResolvedValue(undefined);
        service = new MailService({ sendMail } as unknown as MailerService);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    afterAll(() => {
        process.env = ORIGINAL_ENV;
    });

    function sent(): SendMailOptions {
        expect(sendMail).toHaveBeenCalledTimes(1);
        return sendMail.mock.calls[0][0];
    }

    it('writes the confirmation in the stored language, subject included', async () => {
        await service.sendSignupConfirmation(new UserCreatedEvent(person('de'), 'abc123', LINK));

        const mail = sent();
        expect(mail.subject).toBe('Bestätigen Sie Ihr Ever Works-Konto');
        const html = render(mail);
        expect(html).toContain('<html lang="de">');
        expect(html).not.toContain('dir="rtl"');
    });

    it('writes the welcome e-mail in the stored language', async () => {
        await service.sendWelcomeEmail(new UserConfirmedEvent(person('ja'), LINK));

        expect(render(sent())).toContain('<html lang="ja">');
    });

    it('writes the password change in the stored language, with the date written that way', async () => {
        const changedAt = new Date('2026-12-23T09:30:00.000Z');
        await service.sendPasswordChanged(new UserPasswordChangedEvent(person('de'), changedAt));

        const mail = sent();
        expect(mail.subject).toBe('Ihr Ever Works-Passwort wurde geändert');
        expect(mail.context?.changedAt).toContain('Dezember 2026');
        const html = render(mail);
        expect(html).toContain('<html lang="de">');
        expect(html).toContain('Geändert am:');
    });

    it('keeps an IP address whole after a right-to-left label', async () => {
        const changedAt = new Date('2026-12-23T09:30:00.000Z');
        await service.sendPasswordChanged(
            new UserPasswordChangedEvent(person('ar'), changedAt, '2001:db8::7'),
        );
        expect(render(sent())).toContain('<bdi>2001:db8::7</bdi>');

        sendMail.mockClear();
        const event = new UserNewDeviceLoginEvent(
            person('he'),
            changedAt,
            'Mac',
            'Firefox',
            'Lisbon',
            '2001:db8::7',
            'abc123',
            LINK,
            LINK,
        );
        await service.sendNewDeviceAlert(event);
        expect(render(sent())).toContain('<bdi>2001:db8::7</bdi>');
    });

    it('writes the password change in English for an account with no language', async () => {
        await service.sendPasswordChanged(new UserPasswordChangedEvent(person(null), new Date()));

        expect(sent().subject).toBe('Your Ever Works password has been changed');
    });

    it('writes the new-device warning in the stored language, right to left in Hebrew', async () => {
        const loginAt = new Date('2026-12-23T09:30:00.000Z');
        const event = new UserNewDeviceLoginEvent(
            person('he'),
            loginAt,
            'Mac',
            'Firefox',
            'Lisbon',
            '203.0.113.7',
            'abc123',
            LINK,
            LINK,
        );
        await service.sendNewDeviceAlert(event);

        const mail = sent();
        expect(mail.subject).toBe('כניסה חדשה לחשבון שלכם ב-Ever Works');
        const html = render(mail);
        expect(html).toContain('<html lang="he" dir="rtl">');
        expect(html).toContain('<bdi>Mara Lind</bdi>');
    });

    it('writes the deletion link in the stored language, its length too', async () => {
        const mailer = new AccountDeletionMailer({ sendMail } as unknown as MailerService);
        await mailer.sendDeletionLink({
            to: 'mara.lind@example.com',
            firstName: 'Mara Lind',
            deleteUrl: LINK,
            keepAccountUrl: LINK,
            expiresInMinutes: 30,
            locale: 'de',
        });

        const mail = sent();
        expect(mail.subject).toBe('Bestätigen Sie die Löschung Ihres Ever Works-Kontos');
        expect(render(mail)).toContain('Diese Löschanfrage läuft in 30 Minuten ab.');
    });

    it('writes the deletion request of the account e-mail handler in the stored language', async () => {
        await service.sendAccountDeletionConfirmation(
            new UserAccountDeletionEvent(person('de'), 'abc123', LINK, LINK),
        );

        const mail = sent();
        expect(mail.subject).toBe('Kontolöschung bestätigen');
        expect(mail.context?.expiresIn).toBe('24 Stunden');
    });

    it('writes the deleted-account receipt in the language the account had, its date too', async () => {
        const mailer = new AccountDeletionMailer({ sendMail } as unknown as MailerService);
        await mailer.sendDeletedConfirmation({
            to: 'mara.lind@example.com',
            deletedAt: new Date('2026-12-23T09:30:00.000Z'),
            summary: { workspaceDeleted: true, worksDeleted: 2 },
            locale: 'de',
        });

        const mail = sent();
        expect(mail.subject).toBe('Ihr Ever Works-Konto wurde gelöscht');
        expect(mail.context?.deletedAt).toBe('23. Dezember 2026 um 09:30 UTC');
        const html = render(mail);
        expect(html).toContain('<html lang="de">');
        expect(html).not.toContain('Workspace:');
    });

    it('writes a member invitation in the language of the invitee, role included', async () => {
        const work = {
            id: 'work-1',
            name: 'Harbor Notes',
            slug: 'harbor-notes',
        } as unknown as Work;
        const inviter = person('ja', 'Lio Park');
        await service.sendMemberInvitation(
            new MemberInvitedEvent(person('de'), inviter, work, 'editor', LINK),
        );

        const mail = sent();
        expect(mail.subject).toBe('Sie wurden eingeladen, an Harbor Notes mitzuarbeiten');
        expect(mail.context?.roleName).toBe('Bearbeiter');
        expect(render(mail)).toContain("<html lang='de'>");
    });

    it('writes an ownership offer in the language of the account at the invited address', async () => {
        const work = {
            id: 'work-1',
            name: 'Harbor Notes',
            slug: 'harbor-notes',
        } as unknown as Work;
        const event = new WorkInvitationIssuedEvent(
            person('ja', 'Lio Park'),
            work,
            'owner-claim',
            LINK,
            'mara.lind@example.com',
            new Date('2026-12-30T09:30:00.000Z'),
            'mara-lind',
            'fr',
        );
        await service.sendWorkInvitation(event);

        const mail = sent();
        expect(mail.subject).toBe('Revendiquez la propriété de Harbor Notes');
        const html = render(mail);
        expect(html).toContain("<html lang='fr'>");
        expect(html).toContain('décembre 2026');
    });

    it('writes an organization invitation in the language of the invitee, bold where it puts the name', async () => {
        await service.sendOrganizationInvitation({
            recipientEmail: 'mara.lind@example.com',
            organizationName: 'Harbor & Co',
            inviterName: null,
            acceptUrl: LINK,
            expiresAt: new Date('2026-12-30T09:30:00.000Z'),
            locale: 'ar',
        });

        const mail = sent();
        const html = render(mail);
        expect(html).toContain("<html lang='ar' dir='rtl'>");
        expect(html).toContain('<bdi><strong>Harbor &amp; Co</strong></bdi>');
        expect(html).toContain('<bdi>أحد زملائك في الفريق</bdi>');
        expect(html).not.toContain('A teammate');
    });

    it('writes a budget alert in the language of the account, amounts included', async () => {
        await service.sendBudgetAlertEmail('mara.lind@example.com', 'Mara Lind', {
            workName: 'Harbor Notes',
            scopeLabel: 'Gesamtes Work',
            capability: 'ai-provider',
            threshold: '100',
            currentSpendCents: 10100,
            capCents: 10000,
            currency: 'usd',
            periodLabel: 'Dezember 2026',
            settingsUrl: LINK,
            locale: 'de',
        });

        const mail = sent();
        expect(mail.subject).toBe('[Ever Works] Budgetlimit für Harbor Notes erreicht');
        expect(mail.context?.thresholdTitle).toBe('Budgetlimit erreicht');
        expect(mail.context?.percentLabel).toBe('101\u00a0%');
        expect(render(mail)).toContain('101,00');
    });

    it('writes the e-mail around a notification in the language of the account', async () => {
        await service.sendNotificationEmail('mara.lind@example.com', 'Mara Lind', {
            title: 'Build <b>finished</b>',
            message: 'The site build finished.',
            eventTitle: 'Builds & deploys',
            actionUrl: '/works/w-1',
            settingsPath: '/settings/notifications',
            locale: 'de',
        });

        const mail = sent();
        expect(mail.subject).toBe('[Ever Works] Build finished');
        expect(mail.context?.actionLabel).toBe('Öffnen');
        const html = render(mail);
        expect(html).toContain('<strong>Builds &amp; deploys</strong>');
        expect(html).toContain('Benachrichtigung');
    });

    it('keeps the punctuation of an English notification in place in a right-to-left e-mail', async () => {
        await service.sendNotificationEmail('mara.lind@example.com', 'Mara Lind', {
            title: 'Build finished for Harbor & Notes!',
            message: 'The site build finished in 2 minutes.',
            eventTitle: 'Builds',
            actionUrl: '/works/w-1',
            settingsPath: '/settings/notifications',
            locale: 'ar',
        });

        const html = render(sent());
        expect(html).toContain('<bdi>Build finished for Harbor &amp; Notes!</bdi>');
        expect(html).toContain('<bdi>The site build finished in 2 minutes.</bdi>');
    });

    it('keeps the letters of a currency symbol together in a right-to-left budget alert', async () => {
        const budget = {
            workName: 'Harbor Notes',
            scopeLabel: 'Work',
            capability: 'ai-provider',
            threshold: '90' as const,
            currentSpendCents: 9050,
            capCents: 10000,
            currency: 'usd',
            periodLabel: '2026',
            settingsUrl: LINK,
        };
        await service.sendBudgetAlertEmail('mara.lind@example.com', 'Mara Lind', {
            ...budget,
            locale: 'ar',
        });
        expect(sent().context?.spentLabel).toBe('\u200f90.50\u00a0US$\u200e');
        expect(sent().context?.capLabel).toBe('\u200f100.00\u00a0US$\u200e');
        expect(render(sent())).toMatch(/<strong>Work:<\/strong>\s*<bdi>Harbor Notes<\/bdi><br/);
        expect(sent().context?.thresholdSubtitle).toBe(
            'تم استخدام 91\u200e%\u200e من حد هذه الفترة.',
        );

        sendMail.mockClear();
        await service.sendBudgetAlertEmail('mara.lind@example.com', 'Mara Lind', {
            ...budget,
            locale: 'de',
        });
        expect(sent().context?.spentLabel).toBe('90,50\u00a0$');
    });

    it('says in the budget sentence the share of the cap the bar shows', async () => {
        const budget = {
            workName: 'Harbor Notes',
            scopeLabel: 'Work',
            capability: 'ai-provider',
            threshold: '90' as const,
            currentSpendCents: 9050,
            capCents: 10000,
            currency: 'usd',
            periodLabel: '2026',
            settingsUrl: LINK,
        };
        await service.sendBudgetAlertEmail('mara.lind@example.com', 'Mara Lind', budget);
        expect(sent().context?.percentLabel).toBe('91%');
        expect(sent().context?.thresholdSubtitle).toBe('91% of this period’s cap is now used.');

        sendMail.mockClear();
        await service.sendBudgetAlertEmail('mara.lind@example.com', 'Mara Lind', {
            ...budget,
            threshold: '75',
            currentSpendCents: 8040,
            locale: 'tr',
        });
        expect(sent().context?.percentLabel).toBe('%80');
        expect(sent().context?.thresholdSubtitle).toBe(
            'Bu dönemin limitinin %80 kadarı kullanıldı.',
        );
    });

    it('says how far past the cap the spending went, with the bar full', async () => {
        await service.sendBudgetAlertEmail('mara.lind@example.com', 'Mara Lind', {
            workName: 'Harbor Notes',
            scopeLabel: 'Work',
            capability: 'ai-provider',
            threshold: 'overage',
            currentSpendCents: 25000,
            capCents: 10000,
            currency: 'usd',
            periodLabel: '2026',
            settingsUrl: LINK,
        });

        expect(sent().context?.percentLabel).toBe('250%');
        expect(sent().context?.progressWidth).toBe('100%');
    });

    // $99.60 of $100 rounded to "100% of this period's cap is now used" under "You are about to
    // hit your budget cap".
    it('never says the whole cap is used while the spending is still below it', async () => {
        await service.sendBudgetAlertEmail('mara.lind@example.com', 'Mara Lind', {
            workName: 'Harbor Notes',
            scopeLabel: 'Work',
            capability: 'ai-provider',
            threshold: '90',
            currentSpendCents: 9960,
            capCents: 10000,
            currency: 'usd',
            periodLabel: '2026',
            settingsUrl: LINK,
        });

        expect(sent().context?.percentLabel).toBe('99%');
        expect(sent().context?.thresholdSubtitle).toContain('99%');
        expect(sent().context?.progressWidth).toBe('99%');
    });

    it('says 0% for a cap of 0, without dividing by it', async () => {
        await service.sendBudgetAlertEmail('mara.lind@example.com', 'Mara Lind', {
            workName: 'Harbor Notes',
            scopeLabel: 'Work',
            capability: 'ai-provider',
            threshold: '75',
            currentSpendCents: 500,
            capCents: 0,
            currency: 'usd',
            periodLabel: '2026',
            settingsUrl: LINK,
        });

        expect(sent().context?.percentLabel).toBe('0%');
        expect(sent().context?.progressWidth).toBe('0%');
    });

    it('keeps the provider login whole in a right-to-left ownership offer', async () => {
        const work = {
            id: 'work-1',
            name: 'Harbor Notes',
            slug: 'harbor-notes',
        } as unknown as Work;
        const event = new WorkInvitationIssuedEvent(
            person('en', 'Lio Park'),
            work,
            'owner-claim',
            LINK,
            'mara.lind@example.com',
            new Date('2026-12-30T09:30:00.000Z'),
            'mara-lind',
            'ar',
        );
        await service.sendWorkInvitation(event);

        expect(render(sent())).toContain('<bdi>@mara-lind</bdi>');
    });

    it('writes an Arabic e-mail from right to left', async () => {
        await service.sendWelcomeEmail(new UserConfirmedEvent(person('ar'), LINK));

        const html = render(sent());
        expect(html).toContain('<html lang="ar" dir="rtl">');
        expect(html).toContain('<div class="container" dir="rtl">');
        expect(html).toContain('<bdi>Mara Lind</bdi>');
    });

    it('escapes a name in another language exactly as in English', async () => {
        const name = `<b>x</b> "Ma'ra" & co`;
        await service.sendWelcomeEmail(new UserConfirmedEvent(person('de', name), LINK));

        const html = render(sent());
        expect(html).not.toContain('<b>x</b>');
        expect(html).toContain('&lt;b&gt;x&lt;/b&gt; &quot;Ma&#x27;ra&quot; &amp; co');
    });

    it('falls back to English for a language that is not one of ours', async () => {
        await service.sendWelcomeEmail(new UserConfirmedEvent(person('xx'), LINK));

        expect(sent().subject).toBe('Welcome to Ever Works!');
    });

    describe('password reset and sign-in link', () => {
        it('use the language of the page when the person has none stored', async () => {
            await service.sendForgotPassword(
                new UserForgotPasswordEvent(person(null), 'abc123', LINK, '1 hour', 60, 'fr'),
            );

            const mail = sent();
            expect(mail.subject).toBe('Réinitialisez votre mot de passe Ever Works');
            expect(mail.context?.expiresIn).toBe('1\u00a0heure');
        });

        it('keep the stored language over the language of the page', async () => {
            await service.sendMagicLink(
                new UserMagicLinkRequestedEvent(
                    person('de'),
                    'abc123',
                    LINK,
                    '15 minutes',
                    15,
                    'fr',
                ),
            );

            const mail = sent();
            expect(render(mail)).toMatch(/<html lang=['"]de['"]>/);
            expect(mail.context?.expiresIn).toBe('15 Minuten');
        });

        it('keep the English length of time word for word', async () => {
            await service.sendMagicLink(
                new UserMagicLinkRequestedEvent(
                    person(null),
                    'abc123',
                    LINK,
                    '15 minutes',
                    15,
                    null,
                ),
            );

            expect(sent().context?.expiresIn).toBe('15 minutes');
        });

        it('write the length of time in the language of the e-mail', async () => {
            await service.sendMagicLink(
                new UserMagicLinkRequestedEvent(person('ar'), 'abc123', LINK, '15 minutes', 15),
            );

            expect(sent().context?.expiresIn).toBe('15 دقيقة');
        });
    });
});
