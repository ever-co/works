/** Why there is no token. `cancelled`: the page was left, so nothing is to be sent any more. */
export type CaptchaFailure = 'blocked' | 'unsupported' | 'refused' | 'cancelled';

export interface CaptchaAnswer {
    /** Empty when `failure` says why. */
    readonly token: string;
    readonly failure?: CaptchaFailure;
}

interface TurnstileRenderOptions {
    sitekey: string;
    /** `interaction-only`: the box appears only when Cloudflare wants something from the person. */
    appearance: 'always' | 'execute' | 'interaction-only';
    /** Cloudflare throws on any other value. */
    size: 'normal' | 'compact' | 'flexible';
    theme: 'light' | 'dark' | 'auto';
    language: string;
    'retry-interval': number;
    callback: (token: string) => void;
    'before-interactive-callback': () => void;
    'after-interactive-callback': () => void;
    'error-callback': (errorCode: string) => boolean;
    'unsupported-callback': () => void;
}

declare global {
    interface Window {
        turnstile?: {
            render: (container: HTMLElement, options: TurnstileRenderOptions) => string | undefined;
            remove: (widgetId: string) => void;
        };
    }
}

/** How long Cloudflare may check in silence. It never runs while a person has something to do. */
const SILENCE_LIMIT_MS = 20_000;

/** Turnstile's own pause before its second try; its default is eight seconds. */
const RETRY_PAUSE_MS = 2_000;

/** `normal` is 300 px wide and cannot shrink; `compact` is 150 px wide. */
const NORMAL_WIDTH_PX = 300;

/** The frame of the check itself could not load. */
const FRAME_BLOCKED = '200500';

/** A wrong site key, host name or clock: Cloudflare advises against another try. */
const FINAL_ERRORS = /^(?:1101|1102|2001|4000)/;

interface TurnstileQuestion {
    readonly host: HTMLElement;
    readonly sitekey: string;
    /** Whether the box is waiting for the person right now. */
    readonly onAsking: (asking: boolean) => void;
}

interface RunningQuestion {
    readonly answer: Promise<CaptchaAnswer>;
    readonly cancel: () => void;
}

/**
 * Asks Cloudflare for one token. A token can be used once, so every request gets its own widget,
 * and the widget is removed with the answer.
 */
export function askTurnstile({ host, sitekey, onAsking }: TurnstileQuestion): RunningQuestion {
    let resolve: (answer: CaptchaAnswer) => void = () => {};
    const answer = new Promise<CaptchaAnswer>((resolvePromise) => {
        resolve = resolvePromise;
    });
    let widgetId: string | undefined;
    let silence: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    let asking = false;
    let errors = 0;

    const removeWidget = () => {
        if (widgetId) window.turnstile?.remove(widgetId);
        widgetId = undefined;
    };

    const settle = (result: CaptchaAnswer) => {
        if (settled) return;
        settled = true;
        clearTimeout(silence);
        onAsking(false);
        removeWidget();
        resolve(result);
    };

    const fail = (failure: CaptchaFailure) => settle({ token: '', failure });

    const limitSilence = () => {
        clearTimeout(silence);
        silence = setTimeout(() => fail('refused'), SILENCE_LIMIT_MS);
    };

    const setAsking = (next: boolean) => {
        asking = next;
        onAsking(next);
        if (next) {
            clearTimeout(silence);
        } else {
            limitSilence();
        }
    };

    const handleError = (errorCode: string) => {
        if (FINAL_ERRORS.test(errorCode)) {
            fail('refused');
            return;
        }
        // The person did not finish in time: Turnstile shows them a new box by itself.
        if (asking) return;

        errors += 1;
        if (errors === 1) {
            limitSilence(); // Turnstile tries once more by itself.
            return;
        }
        fail(errorCode === FRAME_BLOCKED ? 'blocked' : 'refused');
    };

    limitSilence();
    try {
        widgetId = window.turnstile?.render(host, {
            sitekey,
            appearance: 'interaction-only',
            size: host.clientWidth >= NORMAL_WIDTH_PX ? 'normal' : 'compact',
            theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
            language: document.documentElement.lang || 'auto',
            'retry-interval': RETRY_PAUSE_MS,
            callback: (token) => settle({ token }),
            'before-interactive-callback': () => setAsking(true),
            'after-interactive-callback': () => setAsking(false),
            'error-callback': (errorCode) => {
                handleError(String(errorCode));
                return true; // Handled here; otherwise Cloudflare writes it to the console.
            },
            'unsupported-callback': () => fail('unsupported'),
        });
    } catch {
        fail('refused');
    }
    // `render` may answer before it returns the id of the widget.
    if (settled) removeWidget();

    return { answer, cancel: () => fail('cancelled') };
}
