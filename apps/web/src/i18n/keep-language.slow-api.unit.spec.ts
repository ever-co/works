import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { api } = vi.hoisted(() => ({
    api: { stored: 'en', answersAfterMs: 0 },
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth', () => ({
    getAuthFromRequest: async () => ({ isAuthenticated: true, isExpired: false }),
}));
/** Like the API: right before the write it looks whether the caller has given up. */
vi.mock('@/lib/api/auth', () => ({
    authAPI: {
        updateLanguage: (locale: string, signal: AbortSignal) =>
            new Promise<object>((resolve, reject) => {
                signal.addEventListener('abort', () => reject(signal.reason));
                setTimeout(() => {
                    if (!signal.aborted) {
                        api.stored = locale;
                    }
                    resolve({});
                }, api.answersAfterMs);
            }),
    },
}));

import { POST } from '@/app/api/me/language/route';

const SITE = 'http://localhost:3000';

/** `AbortSignal.timeout` has a clock of its own that the fake one does not move. */
function timeoutOnTheFakeClock(ms: number): AbortSignal {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('Too slow', 'TimeoutError')), ms);
    return controller.signal;
}

/** The page, the route and the API together, with only the network between them replaced. */
describe('keepLanguage with an API that needs 7 seconds', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.useFakeTimers();
        vi.spyOn(AbortSignal, 'timeout').mockImplementation(timeoutOnTheFakeClock);
        vi.stubGlobal('fetch', (path: string, init: RequestInit) =>
            POST(
                new NextRequest(`${SITE}${path}`, {
                    method: 'POST',
                    body: init.body as string,
                    headers: { origin: SITE, 'content-type': 'application/json' },
                    signal: init.signal ?? undefined,
                }),
            ),
        );
        api.stored = 'en';
        api.answersAfterMs = 7000;
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('stores a single choice', async () => {
        const { keepLanguage } = await import('./keep-language');
        keepLanguage('de');
        await vi.advanceTimersByTimeAsync(20_000);
        expect(api.stored).toBe('de');
    });

    it('stores French when the person picks German and French a second later', async () => {
        const { keepLanguage } = await import('./keep-language');
        keepLanguage('de');
        await vi.advanceTimersByTimeAsync(1000);
        keepLanguage('fr');
        await vi.advanceTimersByTimeAsync(40_000);
        expect(api.stored).toBe('fr');
    });

    it('stores French when it is picked while German is tried again', async () => {
        const { keepLanguage } = await import('./keep-language');
        keepLanguage('de');
        await vi.advanceTimersByTimeAsync(6000);
        keepLanguage('fr');
        await vi.advanceTimersByTimeAsync(40_000);
        expect(api.stored).toBe('fr');
    });

    it('stores the choice of a person who leaves the page during the first try', async () => {
        const { keepLanguage } = await import('./keep-language');
        keepLanguage('de');
        await vi.advanceTimersByTimeAsync(1000);
        window.dispatchEvent(new Event('pagehide'));
        await vi.advanceTimersByTimeAsync(7000);
        expect(api.stored).toBe('de');
    });
});
