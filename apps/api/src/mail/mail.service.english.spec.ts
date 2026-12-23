// The English account e-mails, byte for byte: the subject line and the HTML each
// of them renders to through both ways of sending (the Resend path compiles the
// template itself; SMTP goes through the mailer's adapter, which inlines the CSS).
// The fixtures were rendered from develop before an e-mail could be sent in
// another language, so any change to the English output fails here.
// `UPDATE_MAIL_FIXTURES=1` rewrites them; only do that for a wanted English change.

const ORIGINAL_ENV = { ...process.env };

import * as fs from 'fs';
import * as path from 'path';
import Handlebars from 'handlebars';
import { HandlebarsAdapter } from '@nestjs-modules/mailer/adapters/handlebars.adapter';
import type { MailerOptions } from '@nestjs-modules/mailer';
import type { User } from '@ever-works/agent/entities';
import { MailService } from './mail.service';
import { TEMPLATES_DIR, resolveTemplatePath } from './templates';
import {
    UserConfirmedEvent,
    UserCreatedEvent,
    UserForgotPasswordEvent,
    UserMagicLinkRequestedEvent,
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

type Send = (service: MailService, user: User) => Promise<void>;

const EMAILS: Record<string, Send> = {
    'signup-confirmation': (service, user) =>
        service.sendSignupConfirmation(new UserCreatedEvent(user, 'abc123', URL_WITH_QUERY)),
    'forgot-password': (service, user) =>
        service.sendForgotPassword(
            new UserForgotPasswordEvent(user, 'abc123', URL_WITH_QUERY, '1 hour'),
        ),
    'magic-link': (service, user) =>
        service.sendMagicLink(
            new UserMagicLinkRequestedEvent(user, 'abc123', URL_WITH_QUERY, '15 minutes'),
        ),
    welcome: (service, user) =>
        service.sendWelcomeEmail(new UserConfirmedEvent(user, URL_WITH_QUERY)),
};

async function capture(template: string, user: User): Promise<SendMailOptions> {
    const sendMail = jest.fn().mockResolvedValue(undefined);
    const service = new MailService({ sendMail } as unknown as MailerService);
    await EMAILS[template](service, user);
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

describe('English account e-mails stay byte for byte as they were', () => {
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

    for (const template of Object.keys(EMAILS)) {
        it(`${template}: subject and both renderings`, async () => {
            for (const nameCase of Object.keys(NAMES) as NameCase[]) {
                for (const locale of LOCALES) {
                    const mail = await capture(template, userWith(NAMES[nameCase], locale));
                    expect(mail.template).toBe(template);
                    expectFixture(`${template}.${nameCase}.subject.txt`, mail.subject as string);
                    expectFixture(`${template}.${nameCase}.resend.html`, renderLikeResend(mail));
                    expectFixture(`${template}.${nameCase}.smtp.html`, await renderLikeSmtp(mail));
                }
            }
        });
    }
});
