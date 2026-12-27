const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js';

/** For a connection that neither delivers the script nor fails; a blocked one reports at once. */
const LOAD_LIMIT_MS = 15_000;

let loading: Promise<boolean> | null = null;

function requestScript(): Promise<boolean> {
    return new Promise((resolve) => {
        const script = document.createElement('script');

        const settle = () => {
            clearTimeout(limit);
            // Some blockers answer with an empty script: it loads, and nothing is there.
            const loaded = Boolean(window.turnstile);
            if (!loaded) script.remove();
            resolve(loaded);
        };
        const limit = setTimeout(settle, LOAD_LIMIT_MS);

        script.src = `${TURNSTILE_SCRIPT_SRC}?render=explicit`;
        script.async = true;
        script.addEventListener('load', settle, { once: true });
        script.addEventListener('error', settle, { once: true });
        document.head.appendChild(script);
    });
}

/**
 * Loads Cloudflare's script once for the whole page. Resolves with `false` when it could not be
 * loaded; the next call then asks for it again, so "Try again" works after an ad blocker was
 * switched off.
 */
export function loadTurnstile(): Promise<boolean> {
    if (window.turnstile) return Promise.resolve(true);
    loading ??= requestScript().finally(() => {
        loading = null;
    });
    return loading;
}
