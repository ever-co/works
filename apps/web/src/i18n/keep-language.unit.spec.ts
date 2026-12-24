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

function bodies(): { locale: string; waitLonger?: boolean }[] {
    return fetchMock.mock.calls.map((call) => JSON.parse((call[1] as RequestInit).body as string));
}

function signalOfCall(index: number): AbortSignal | null | undefined {
    return (fetchMock.mock.calls[index][1] as RequestInit).signal;
}

const TOO_SLOW = () => new Response(null, { status: 202 });

function neverAnswers(_url: string, init: RequestInit): Promise<Response> {
    return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('ended')));
    });
}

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

    it('tries once more, with more time, when the API was too slow', async () => {
        const { keepLanguage } = await loadKeepLanguage();
        fetchMock.mockImplementation(async () => TOO_SLOW());
        keepLanguage('de');
        await vi.waitFor(() =>
            expect(bodies()).toEqual([{ locale: 'de' }, { locale: 'de', waitLonger: true }]),
        );
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('sends the newer choice instead of trying the older one again', async () => {
        const { keepLanguage } = await loadKeepLanguage();
        let answer: (response: Response) => void = () => undefined;
        fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (answer = resolve)));
        keepLanguage('de');
        keepLanguage('fr');
        answer(TOO_SLOW());
        await vi.waitFor(() => expect(bodies()).toEqual([{ locale: 'de' }, { locale: 'fr' }]));
    });

    it('ends a second try as soon as a newer choice is made', async () => {
        const { keepLanguage } = await loadKeepLanguage();
        fetchMock.mockResolvedValueOnce(TOO_SLOW()).mockImplementationOnce(neverAnswers);
        keepLanguage('de');
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        expect(signalOfCall(1)?.aborted).toBe(false);
        keepLanguage('fr');
        expect(signalOfCall(1)?.aborted).toBe(true);
        await vi.waitFor(() => expect(sentLocales()).toEqual(['de', 'de', 'fr']));
    });

    it('sends a language again when the person comes back to it after its second try was ended', async () => {
        const { keepLanguage } = await loadKeepLanguage();
        fetchMock.mockResolvedValueOnce(TOO_SLOW()).mockImplementationOnce(neverAnswers);
        keepLanguage('de');
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        keepLanguage('fr');
        keepLanguage('de');
        await vi.waitFor(() => expect(sentLocales()).toEqual(['de', 'de', 'de']));
    });

    it('sends the choice with more time when the page goes away during its first try', async () => {
        const { keepLanguage } = await loadKeepLanguage();
        fetchMock.mockReturnValueOnce(answerLater().reply);
        keepLanguage('de');
        window.dispatchEvent(new Event('pagehide'));
        expect(bodies()).toEqual([{ locale: 'de' }, { locale: 'de', waitLonger: true }]);
        window.dispatchEvent(new Event('pagehide'));
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('goes through no Server Action, which the router would wait for before switching', () => {
        const source = fs.readFileSync(path.join(__dirname, 'keep-language.ts'), 'utf8');
        expect(source).not.toMatch(/from '@\/app\/actions/);
        expect(source).not.toContain("'use server'");
    });
});
