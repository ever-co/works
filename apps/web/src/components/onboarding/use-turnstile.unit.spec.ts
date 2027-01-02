import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useTurnstile, TURNSTILE_SITEKEY } from './use-turnstile';

describe('useTurnstile: one token per question', () => {
    const render = vi.fn();
    const remove = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        window.turnstile = { render, remove };
    });

    afterEach(() => {
        delete window.turnstile;
    });

    function useTurnstileInBox() {
        const turnstile = useTurnstile(TURNSTILE_SITEKEY);
        turnstile.box.hostRef.current ??= document.createElement('div');
        return turnstile;
    }

    it('asks in the box of the caller, with a widget of its own each time', async () => {
        render.mockImplementation((_host, options) => {
            options.callback(`token-${render.mock.calls.length}`);
            return 'widget';
        });
        const { result } = renderHook(useTurnstileInBox);

        await expect(result.current.getToken()).resolves.toBe('token-1');
        await expect(result.current.solve()).resolves.toEqual({ token: 'token-2' });

        const [host, options] = render.mock.calls[0];
        expect(host).toBe(result.current.box.hostRef.current);
        expect(options.sitekey).toBe(TURNSTILE_SITEKEY);
    });

    it('tells the box when the person has something to do', async () => {
        render.mockReturnValue('widget');
        const { result } = renderHook(useTurnstileInBox);
        void result.current.getToken();
        await waitFor(() => expect(render).toHaveBeenCalled());

        act(() => render.mock.calls[0][1]['before-interactive-callback']());
        expect(result.current.box.asking).toBe(true);

        act(() => render.mock.calls[0][1].callback('token'));
        expect(result.current.box.asking).toBe(false);
    });

    it('removes the widget when the page is left in the middle of it', async () => {
        render.mockReturnValue('widget');
        const { result, unmount } = renderHook(useTurnstileInBox);
        void result.current.getToken();
        await waitFor(() => expect(render).toHaveBeenCalled());

        unmount();

        expect(remove).toHaveBeenCalledWith('widget');
    });

    it('answers nobody who asks for a token alone when the page is left, so nothing is sent', async () => {
        render.mockReturnValue('widget');
        const { result, unmount } = renderHook(useTurnstileInBox);
        const send = vi.fn();
        void result.current.getToken().then(send);
        await waitFor(() => expect(render).toHaveBeenCalled());

        unmount();
        await act(async () => {});

        expect(remove).toHaveBeenCalledWith('widget');
        expect(send).not.toHaveBeenCalled();
    });

    it('answers only the newest of two questions for a token alone', async () => {
        render.mockReturnValue('widget');
        const { result } = renderHook(useTurnstileInBox);
        const sendFirst = vi.fn();
        void result.current.getToken().then(sendFirst);
        await waitFor(() => expect(render).toHaveBeenCalledTimes(1));
        const second = result.current.getToken();
        await waitFor(() => expect(render).toHaveBeenCalledTimes(2));

        act(() => render.mock.calls[1][1].callback('token-2'));

        await expect(second).resolves.toBe('token-2');
        expect(sendFirst).not.toHaveBeenCalled();
    });

    it('says that the script is blocked, and getToken stays an empty string then', async () => {
        delete window.turnstile;
        const { result } = renderHook(useTurnstileInBox);

        const answer = result.current.solve();
        const token = result.current.getToken();
        document
            .querySelector('script[src^="https://challenges.cloudflare.com/"]')
            ?.dispatchEvent(new Event('error'));

        await expect(answer).resolves.toEqual({ token: '', failure: 'blocked' });
        await expect(token).resolves.toBe('');
        await waitFor(() => expect(result.current.ready).toBe(true));
    });
});

describe('useTurnstile: whose site key', () => {
    const script = () =>
        document.querySelector('script[src^="https://challenges.cloudflare.com/"]');

    afterEach(() => {
        vi.unstubAllGlobals();
        script()?.remove();
    });

    it.each([
        'https://works.example.com',
        'http://localhost:3000',
        'https://ever.works.example.com',
    ])('loads nothing from Cloudflare on %s, and makes nobody wait for it', async (origin) => {
        vi.stubGlobal('location', new URL(origin));

        const { result } = renderHook(() => useTurnstile());

        await waitFor(() => expect(result.current.ready).toBe(true));
        await expect(result.current.getToken()).resolves.toBe('');
        expect(script()).toBeNull();
    });

    it.each(['https://ever.works', 'https://app.ever.works', 'https://demo.ever.works'])(
        'loads the captcha on %s and is ready only once it did',
        async (origin) => {
            vi.stubGlobal('location', new URL(origin));

            const { result } = renderHook(() => useTurnstile());

            expect(script()).not.toBeNull();
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(result.current.ready).toBe(false);

            script()?.dispatchEvent(new Event('load'));
            await waitFor(() => expect(result.current.ready).toBe(true));
        },
    );
});

describe('the site key of an installation', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        delete window.turnstile;
    });

    async function sitekeyInUse(): Promise<string | undefined> {
        const render = vi.fn((_host: HTMLElement, _options: { sitekey: string }) => 'widget');
        window.turnstile = { render, remove: vi.fn() };
        const { result, unmount } = renderHook(() => {
            const turnstile = useTurnstile();
            turnstile.box.hostRef.current ??= document.createElement('div');
            return turnstile;
        });
        const answer = result.current.solve();
        await act(async () => {});
        const sitekey = render.mock.calls.at(0)?.[1].sitekey;
        unmount();
        await answer;
        return sitekey;
    }

    it('is its own one, and none without it outside our own hosts', async () => {
        expect(await sitekeyInUse()).toBeUndefined();

        vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITEKEY', 'own-key');
        expect(await sitekeyInUse()).toBe('own-key');
    });
});
