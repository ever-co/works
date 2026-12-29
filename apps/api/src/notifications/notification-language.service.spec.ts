import * as fs from 'fs';
import * as path from 'path';

jest.mock('@ever-works/agent/database', () => ({ UserRepository: class {} }));

import { EMAIL_LOCALES } from '@src/mail/email-locale';
import { EMAIL_TEXTS_DIR } from '@src/mail/email-texts';
import { NotificationLanguageService } from './notification-language.service';

const WEB_MESSAGES = path.resolve(__dirname, '../../../web/messages');

const BUDGET = {
    userId: 'user-1',
    eventKey: 'budget_threshold_warning',
    title: 'Budget at 90%',
    message: 'this Work has used 4500 / 5000 USD cents this period.',
    actionLabel: 'Manage budgets',
    urgent: false,
    text: {
        title: 'budgetNear',
        message: 'budgetWork',
        action: 'manageBudgets',
        values: {
            percent: { percent: 90 },
            spent: { cents: 4500, currency: 'usd' },
            cap: { cents: 5000, currency: 'usd' },
        },
    },
};
const ENGLISH = {
    title: BUDGET.title,
    message: BUDGET.message,
    actionLabel: BUDGET.actionLabel,
};

function serviceFor(locale: string | null) {
    const findById = jest.fn().mockResolvedValue({ id: 'user-1', locale });
    return { findById, service: new NotificationLanguageService({ findById } as never) };
}

function readJson(file: string) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Intl puts no-break spaces into amounts and shares. */
function plainSpaces(text: string): string {
    return text.replace(/\u00a0/g, ' ');
}

describe('NotificationLanguageService', () => {
    it('writes a notification in the language of the profile', async () => {
        const { service } = serviceFor('de');

        const words = await service.wordsFor(BUDGET);

        expect(plainSpaces(words.title)).toBe('Budget zu 90 % verbraucht');
        expect(plainSpaces(words.message)).toBe(
            'Dieses Work hat in diesem Monat 45,00 $ von 50,00 $ seines Budgets verbraucht.',
        );
        expect(words.actionLabel).toBe('Budgets verwalten');
    });

    it('writes the reason of a failure in the same language, and keeps names', async () => {
        const { service } = serviceFor('fr-CA');

        const words = await service.wordsFor({
            ...BUDGET,
            text: {
                message: 'agentTaskFailed',
                values: { agent: 'Nova', task: 'Fix {login}', reason: { phrase: 'runFailed' } },
            },
        });

        expect(words.message).toContain('Nova');
        expect(words.message).toContain('Fix {login}');
        expect(words.message).not.toContain('the run ended');
        expect(words.title).toBe(BUDGET.title);
    });

    it('writes numbers and days the way the language does', async () => {
        const { service } = serviceFor('de');
        const values = {
            percent: { percent: 80 },
            used: { number: 4000 },
            cap: { number: 5000 },
            date: { date: '2026-10-01' },
        };

        const words = await service.wordsFor({
            ...BUDGET,
            text: { message: 'paygNearUntil', values },
        });

        expect(words.message).toContain('4.000');
        expect(words.message).toContain('5.000');
        expect(words.message).toContain('1. Oktober 2026');
    });

    it.each(['en', null, 'tlh'])('keeps the stored words for a profile in %s', async (locale) => {
        const { service } = serviceFor(locale);

        await expect(service.wordsFor(BUDGET)).resolves.toEqual(ENGLISH);
    });

    it('does not look for the person when a notification names no sentences', async () => {
        const { service, findById } = serviceFor('de');
        const notification = { ...BUDGET, text: undefined };

        await expect(service.wordsFor(notification)).resolves.toMatchObject(ENGLISH);
        expect(findById).not.toHaveBeenCalled();
    });

    it.each([
        ['a value is missing', { ...BUDGET.text, values: {} }],
        ['it does not know the sentence', { title: 'fromTheFuture', message: 'fromTheFuture' }],
    ])('keeps the stored words when %s', async (_name, text) => {
        const { service } = serviceFor('de');
        jest.spyOn(service['logger'], 'warn').mockImplementation(() => undefined);

        await expect(service.wordsFor({ ...BUDGET, text })).resolves.toMatchObject(ENGLISH);
    });

    it('keeps the stored words when the person cannot be read', async () => {
        const { service, findById } = serviceFor('de');
        jest.spyOn(service['logger'], 'warn').mockImplementation(() => undefined);
        findById.mockRejectedValue(new Error('connection lost'));

        await expect(service.wordsFor(BUDGET)).resolves.toMatchObject(ENGLISH);
    });

    it.each(EMAIL_LOCALES)('has the same sentences as the app in %s', (locale) => {
        const mail = readJson(path.join(EMAIL_TEXTS_DIR, `${locale}.json`));
        const web = readJson(path.join(WEB_MESSAGES, `${locale}.json`));

        expect({
            titles: mail['notification-titles'],
            messages: mail['notification-messages'],
            actions: mail['notification-actions'],
            phrases: mail['notification-phrases'],
        }).toEqual(web.dashboard.notificationTexts);
    });
});
