import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type KeepLanguageModule = typeof import('./keep-language');

const fetchMock = vi.fn();

/** A fresh copy of the module for each test, so no save is left over from the one before. */
async function loadKeepLanguage(): Promise<KeepLanguageModule> {
    vi.resetModules();
    return import('./keep-language');
}

function sentLocales(): string[] {
    return fetchMock.mock.calls.map((call) => {
        const init = call[1] as RequestInit;
        const body = JSON.parse(init.body as string) as { locale: string };
        return body.locale;
    });
}

function answerLater() {
    let answer: () => void = () => undefined;
    const reply = new Promise<Response>((resolve) => {
        answer = () => resolve(new Response(null, { status: 204 }));
    });
    return { reply, answer };
}

beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('keepLanguage', () => {
    it('sends the language to the route in a request that outlives the page', async () => {
        const { KEEP_LANGUAGE_ROUTE, keepLanguage } = await loadKeepLanguage();
        keepLanguage('de');
        expect(fetchMock).toHaveBeenCalledWith(KEEP_LANGUAGE_ROUTE, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ locale: 'de' }),
            credentials: 'same-origin',
            keepalive: true,
        });
    });

    it('stores the last of two quick switches, after the first save has answered', async () => {
        const { keepLanguage } = await loadKeepLanguage();
        const first = answerLater();
        fetchMock.mockReturnValueOnce(first.reply);
        keepLanguage('de');
        keepLanguage('fr');
        keepLanguage('ja');
        expect(sentLocales()).toEqual(['de']);
        first.answer();
        await vi.waitFor(() => expect(sentLocales()).toEqual(['de', 'ja']));
    });

    it('sends nothing more when the person comes back to the language on its way', async () => {
        const { keepLanguage } = await loadKeepLanguage();
        const first = answerLater();
        fetchMock.mockReturnValueOnce(first.reply);
        keepLanguage('de');
        keepLanguage('fr');
        keepLanguage('de');
        first.answer();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(sentLocales()).toEqual(['de']);
    });

    it('sends the waiting choice at once when the page goes away', async () => {
        const { keepLanguage } = await loadKeepLanguage();
        const first = answerLater();
        fetchMock.mockReturnValueOnce(first.reply);
        keepLanguage('de');
        keepLanguage('ja');
        window.dispatchEvent(new Event('pagehide'));
        expect(sentLocales()).toEqual(['de', 'ja']);
        first.answer();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(sentLocales()).toEqual(['de', 'ja']);
    });

    it('sends nothing when the page goes away with no choice waiting', async () => {
        const { keepLanguage } = await loadKeepLanguage();
        keepLanguage('de');
        await vi.waitFor(() => expect(sentLocales()).toEqual(['de']));
        await new Promise((resolve) => setTimeout(resolve, 0));
        window.dispatchEvent(new Event('pagehide'));
        expect(sentLocales()).toEqual(['de']);
    });

    it('still sends the last choice when the save before it failed', async () => {
        const { keepLanguage } = await loadKeepLanguage();
        fetchMock.mockRejectedValueOnce(new TypeError('offline'));
        keepLanguage('de');
        keepLanguage('ar');
        await vi.waitFor(() => expect(sentLocales()).toEqual(['de', 'ar']));
    });

    it('saves again for a later switch', async () => {
        const { keepLanguage } = await loadKeepLanguage();
        keepLanguage('de');
        await vi.waitFor(() => expect(sentLocales()).toEqual(['de']));
        await new Promise((resolve) => setTimeout(resolve, 0));
        keepLanguage('he');
        await vi.waitFor(() => expect(sentLocales()).toEqual(['de', 'he']));
    });

    it('goes through no Server Action, which the router would wait for before switching', () => {
        const source = fs.readFileSync(path.join(__dirname, 'keep-language.ts'), 'utf8');
        expect(source).not.toMatch(/from '@\/app\/actions/);
        expect(source).not.toContain("'use server'");
    });
});
