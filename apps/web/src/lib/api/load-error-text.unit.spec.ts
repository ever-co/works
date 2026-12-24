// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTranslator } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeNames, readLocaleBundle } from '../__tests__/locale-messages';
import { loadErrorText, settledLoadErrorText } from './load-error-text';

const page = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('next-intl/server', () => ({
    getTranslations: async (namespace: string) =>
        createTranslator({
            locale: page.locale,
            messages: readLocaleBundle(page.locale) as never,
            namespace: namespace as never,
        }),
}));

const LOST_CONNECTION = new TypeError('fetch failed');

beforeEach(() => {
    page.locale = 'en';
});

describe('loadErrorText', () => {
    it.each(localeNames())('says in %s that the server did not answer', async (locale) => {
        page.locale = locale;
        const { noAnswer } = (readLocaleBundle(locale) as { api: { errors: { noAnswer: string } } })
            .api.errors;
        await expect(loadErrorText(LOST_CONNECTION)).resolves.toBe(noAnswer);
    });

    it('keeps the reason the API gives', async () => {
        const refused = new Error('You are not a member of this Organization.');
        await expect(loadErrorText(refused)).resolves.toBe(
            'You are not a member of this Organization.',
        );
    });
});

describe('settledLoadErrorText', () => {
    it('gives no text for a part that was loaded', async () => {
        const [result] = await Promise.allSettled([Promise.resolve([])]);
        await expect(settledLoadErrorText(result)).resolves.toBeNull();
    });

    it('gives the text for a part that was not', async () => {
        const [result] = await Promise.allSettled([Promise.reject(LOST_CONNECTION)]);
        await expect(settledLoadErrorText(result)).resolves.toBe(
            'The server did not answer. Reload the page to try again.',
        );
    });
});

describe('the pages', () => {
    const APP = join(__dirname, '..', '..', 'app');
    const RAW_ERROR_MESSAGE = /instanceof\s+Error\s*\?\s*[\w.]+\.message/;

    it('never show the message of a caught error as it is', () => {
        const pages = readdirSync(APP, { recursive: true, encoding: 'utf8' }).filter((file) =>
            /[\\/]page\.tsx$/.test(file),
        );
        expect(pages.length).toBeGreaterThan(100);
        const raw = pages.filter((file) =>
            RAW_ERROR_MESSAGE.test(readFileSync(join(APP, file), 'utf8')),
        );
        expect(raw).toEqual([]);
    });
});
