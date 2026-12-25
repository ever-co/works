'use client';

import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { isEverHostedDeployment } from '@/lib/about-info';
import { PAGE_IS_LEAVING } from '@/lib/utils/load-new-version';
import { askTurnstile, type CaptchaAnswer } from './ask-turnstile';
import { loadTurnstile } from './turnstile-script';

/**
 * EW-617 G7 — Cloudflare Turnstile (Managed mode) client hook.
 *
 * Loads the Turnstile script with the page and asks for one token right before each captcha-gated
 * API call (`/api/auth/anonymous`, `/api/works/quick-create`, `/api/auth/demo`): a token works
 * once and for five minutes.
 *
 * Clean traffic never sees anything. When Cloudflare wants a click, its box appears in the
 * `<CaptchaBox>` the caller renders, so every caller has to render one where the person looks.
 *
 * Empty sitekey ⇒ no script is loaded, the hook is `ready` at once and the token is an empty
 * string, so the server falls through to its no-op captcha path. This is every installation outside
 * `ever.works` (the built-in key is bound to Ever's own hostnames), unless it sets its own
 * `NEXT_PUBLIC_TURNSTILE_SITEKEY` when the web app is built.
 */

// Public Turnstile sitekey for the `ever.works` / `app.ever.works` /
// `appstage.ever.works` Managed widget (EW-617 G7, created
// 2026-05-15). Cloudflare validates the calling hostname against the
// widget's allowed-domains list, so the sitekey is safe to embed.
export const TURNSTILE_SITEKEY = '0x4AAAAAADQBelkvZYTPpR4t';

/** The installation's own key, else the built-in one on Ever's own hosts, else none. */
function defaultSitekey(): string {
    if (typeof window === 'undefined') return '';
    const ownSitekey = process.env.NEXT_PUBLIC_TURNSTILE_SITEKEY?.trim();
    if (ownSitekey) return ownSitekey;
    return isEverHostedDeployment(window.location.origin) ? TURNSTILE_SITEKEY : '';
}

/** What `<CaptchaBox>` needs. */
export interface CaptchaBoxState {
    /** Where Cloudflare puts its box. */
    readonly hostRef: RefObject<HTMLDivElement | null>;
    /** Whether the person has something to do in it. */
    readonly asking: boolean;
}

export function useTurnstile(sitekey: string = defaultSitekey()) {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const cancelRef = useRef<(() => void) | null>(null);
    const [ready, setReady] = useState(false);
    const [asking, setAsking] = useState(false);

    // `ready` means there is nothing left to wait for: also when the script is blocked, so that
    // nobody waits for a captcha that never comes.
    useEffect(() => {
        let mounted = true;
        const settled = sitekey ? loadTurnstile() : Promise.resolve(false);
        void settled.then(() => {
            if (mounted) setReady(true);
        });
        return () => {
            mounted = false;
        };
    }, [sitekey]);

    useEffect(() => () => cancelRef.current?.(), []);

    /** One fresh token, or why there is none. Never rejects; waits as long as a person solves it. */
    const solve = useCallback(async (): Promise<CaptchaAnswer> => {
        if (!sitekey) return { token: '' };

        const loaded = await loadTurnstile();
        if (!loaded) return { token: '', failure: 'blocked' };

        const host = hostRef.current;
        if (!host) return { token: '', failure: 'refused' };

        cancelRef.current?.();
        const question = askTurnstile({ host, sitekey, onAsking: setAsking });
        cancelRef.current = question.cancel;
        return question.answer;
    }, [sitekey]);

    /**
     * The token alone, empty when there is none: the server decides whether it needs one. Never
     * answers once the page was left or the question was asked again, so nothing is sent for it.
     */
    const getToken = useCallback(async (): Promise<string> => {
        const { token, failure } = await solve();
        if (failure === 'cancelled') return PAGE_IS_LEAVING;
        return token;
    }, [solve]);

    const box: CaptchaBoxState = { hostRef, asking };
    return { ready, solve, getToken, box };
}
