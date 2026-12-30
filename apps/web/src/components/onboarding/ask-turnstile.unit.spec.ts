import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askTurnstile } from './ask-turnstile';

type RenderOptions = Parameters<NonNullable<typeof window.turnstile>['render']>[1];

/** The only values Cloudflare documents for `size`; it throws on any other one. */
const CLOUDFLARE_SIZES = ['normal', 'compact', 'flexible'];

const remove = vi.fn();
const onAsking = vi.fn();
let options: RenderOptions;

function hostOfWidth(width: number): HTMLElement {
    const host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { value: width });
    return host;
}

function ask(width = 400) {
    return askTurnstile({ host: hostOfWidth(width), sitekey: 'key', onAsking });
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    window.turnstile = {
        render: (_host, given) => {
            options = given;
            return 'widget-1';
        },
        remove,
    };
});

afterEach(() => {
    vi.useRealTimers();
    delete window.turnstile;
    document.documentElement.className = '';
    document.documentElement.lang = '';
});

describe('the box', () => {
    it('stays invisible until Cloudflare asks for something', () => {
        ask();

        expect(options.appearance).toBe('interaction-only');
        expect(onAsking).not.toHaveBeenCalled();

        options['before-interactive-callback']();
        expect(onAsking).toHaveBeenLastCalledWith(true);

        options['after-interactive-callback']();
        expect(onAsking).toHaveBeenLastCalledWith(false);
    });

    it.each([
        { width: 400, size: 'normal' },
        { width: 272, size: 'compact' },
    ])('takes the $size size in $width px', ({ width, size }) => {
        ask(width);

        expect(options.size).toBe(size);
        expect(CLOUDFLARE_SIZES).toContain(options.size);
    });

    it('follows the theme and the language of the page', () => {
        document.documentElement.classList.add('dark');
        document.documentElement.lang = 'ar';

        ask();

        expect(options.theme).toBe('dark');
        expect(options.language).toBe('ar');
    });
});

describe('the answer', () => {
    it('is one token, and the widget goes with it', async () => {
        const { answer } = ask();

        options.callback('token-1');

        await expect(answer).resolves.toEqual({ token: 'token-1' });
        expect(remove).toHaveBeenCalledWith('widget-1');
    });

    it('waits as long as a person is solving it', async () => {
        const { answer } = ask();
        options['before-interactive-callback']();

        await vi.advanceTimersByTimeAsync(10 * 60_000);
        options['error-callback']('110620'); // not solved in time: Turnstile shows a new box
        options['error-callback']('110620');
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        options['after-interactive-callback']();
        options.callback('token-late');

        await expect(answer).resolves.toEqual({ token: 'token-late' });
    });

    it('gives up on a check that stays silent', async () => {
        const { answer } = ask();

        await vi.advanceTimersByTimeAsync(20_000);

        await expect(answer).resolves.toEqual({ token: '', failure: 'refused' });
    });

    it('lets Turnstile try once more before it gives up', async () => {
        const { answer } = ask();

        options['error-callback']('300030');
        expect(remove).not.toHaveBeenCalled();
        options['error-callback']('300030');

        await expect(answer).resolves.toEqual({ token: '', failure: 'refused' });
    });

    it.each([
        { name: 'a wrong site key', failure: 'refused', codes: ['110100'] },
        { name: 'a host name that is not allowed', failure: 'refused', codes: ['110200'] },
        { name: 'a frame that cannot load', failure: 'blocked', codes: ['200500', '200500'] },
    ])('names $name as $failure', async ({ codes, failure }) => {
        const { answer } = ask();

        codes.forEach((code) => options['error-callback'](code));

        await expect(answer).resolves.toEqual({ token: '', failure });
    });

    it('names a browser Cloudflare does not support', async () => {
        const { answer } = ask();

        options['unsupported-callback']();

        await expect(answer).resolves.toEqual({ token: '', failure: 'unsupported' });
    });

    it('ends when Cloudflare refuses to draw the widget, and when the page is left', async () => {
        const { answer: leftPage, cancel } = ask();
        cancel();
        await expect(leftPage).resolves.toEqual({ token: '', failure: 'cancelled' });
        expect(remove).toHaveBeenCalledWith('widget-1');

        window.turnstile!.render = () => {
            throw new Error('TurnstileError');
        };
        await expect(ask().answer).resolves.toEqual({ token: '', failure: 'refused' });
    });

    it('removes a widget that answers before it has an id', async () => {
        window.turnstile!.render = (_host, given) => {
            given.callback('token-at-once');
            return 'widget-2';
        };

        await expect(ask().answer).resolves.toEqual({ token: 'token-at-once' });
        expect(remove).toHaveBeenCalledWith('widget-2');
    });
});
