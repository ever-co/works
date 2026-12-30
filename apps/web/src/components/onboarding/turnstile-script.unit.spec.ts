import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadTurnstile } from './turnstile-script';

const scripts = () =>
    Array.from(
        document.querySelectorAll<HTMLScriptElement>(
            'script[src^="https://challenges.cloudflare.com/"]',
        ),
    );

const turnstile = {} as NonNullable<typeof window.turnstile>;

beforeEach(() => vi.useFakeTimers());

afterEach(async () => {
    // Ends a load a test left open, so the next one starts from nothing.
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    delete window.turnstile;
    scripts().forEach((script) => script.remove());
});

it('loads the script once for everybody who asks at the same time', async () => {
    const first = loadTurnstile();
    const second = loadTurnstile();
    expect(scripts()).toHaveLength(1);

    window.turnstile = turnstile;
    scripts()[0].dispatchEvent(new Event('load'));

    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);
    await expect(loadTurnstile()).resolves.toBe(true);
    expect(scripts()).toHaveLength(1);
});

it('says at once that the script is blocked, and asks for it again the next time', async () => {
    const blocked = loadTurnstile();
    scripts()[0].dispatchEvent(new Event('error'));
    await expect(blocked).resolves.toBe(false);

    const again = loadTurnstile();
    expect(scripts()).toHaveLength(1);
    window.turnstile = turnstile;
    scripts()[0].dispatchEvent(new Event('load'));
    await expect(again).resolves.toBe(true);
});

it('counts an empty script from a blocker as blocked', async () => {
    const replaced = loadTurnstile();
    scripts()[0].dispatchEvent(new Event('load'));

    await expect(replaced).resolves.toBe(false);
});

it('does not wait for ever on a connection that never answers', async () => {
    const hanging = loadTurnstile();
    await vi.advanceTimersByTimeAsync(15_000);

    await expect(hanging).resolves.toBe(false);
});
