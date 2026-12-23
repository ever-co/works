'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter, Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { useTurnstile } from '@/components/onboarding/use-turnstile';
import { startAnonymousOnboarding } from '@/app/actions/onboarding/anonymous';

type Phase = 'starting' | 'error';

/** Why there is no guest session; a key of `onboarding.setup.guest.errors`. */
type GuestError = 'attempted' | 'throttled' | 'captcha' | 'error';

// Cross-mount guard key. If a mint "succeeds" but the session doesn't take and
// we land back here, we must NOT auto-remint (that loops until the 5/hour/IP
// throttle) — show the manual fallback instead.
const SESSION_GUARD = 'ew_anon_onboarding_attempted';

function readHashParam(hash: string, key: string): string | null {
    if (!hash) return null;
    try {
        return new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash).get(key);
    } catch {
        return null;
    }
}

/** An unreachable server must end in the page's own message: uncaught, it replaces the page with an error screen. */
async function askForGuestSession(
    input: Parameters<typeof startAnonymousOnboarding>[0],
): ReturnType<typeof startAnonymousOnboarding> {
    try {
        return await startAnonymousOnboarding(input);
    } catch {
        return { success: false, reason: 'error' };
    }
}

export function AnonymousOnboardingBootstrap() {
    const t = useTranslations('onboarding.setup.guest');
    const router = useRouter();
    const { getToken, ready } = useTurnstile();
    const [, startTransition] = useTransition();
    const [phase, setPhase] = useState<Phase>('starting');
    const [guestError, setGuestError] = useState<GuestError>('error');
    // Guard against React StrictMode's dev double-mount (and any remount)
    // firing two mints and burning the throttle. Mirrors the magic-link
    // redeem client's `redeemedTokens` ref.
    const startedRef = useRef(false);
    // If Turnstile never becomes ready (CSP-blocked / ad-blocked), attempt anyway
    // after a grace period so the user isn't stuck on a spinner — the server 400s
    // (captcha) and we fall through to the sign-up affordance.
    const [forceAttempt, setForceAttempt] = useState(false);

    // Kick off the mint inside a transition so the setStates land after the
    // await boundary, not synchronously within the effect (react-hooks/
    // set-state-in-effect). Same shape as the magic-link redeem client.
    const attempt = useCallback(() => {
        startTransition(async () => {
            let alreadyTried = false;
            try {
                alreadyTried = sessionStorage.getItem(SESSION_GUARD) === '1';
                sessionStorage.setItem(SESSION_GUARD, '1');
            } catch {
                /* private mode — the ref guard still prevents same-mount reruns */
            }
            if (alreadyTried) {
                setPhase('error');
                setGuestError('attempted');
                return;
            }

            setPhase('starting');
            const corrId =
                typeof window !== 'undefined'
                    ? readHashParam(window.location.hash, 'corrId')
                    : null;
            const captchaToken = await getToken(); // '' when Turnstile unavailable
            const result = await askForGuestSession({
                captchaToken: captchaToken || undefined,
                correlationId: corrId || undefined,
            });
            if (result.success) {
                // Cookie is set. Re-render THIS url (hash preserved — refresh()
                // never touches the URL) so the server page takes the authed
                // branch and mounts the wizard, which reads #prompt from the hash.
                router.refresh();
                return;
            }
            setPhase('error');
            setGuestError(result.reason ?? 'error');
        });
    }, [getToken, router, startTransition]);

    useEffect(() => {
        const timer = setTimeout(() => setForceAttempt(true), 8000);
        return () => clearTimeout(timer);
    }, []);

    useEffect(() => {
        if (startedRef.current) return;
        if (!ready && !forceAttempt) return;
        startedRef.current = true;
        attempt();
    }, [ready, forceAttempt, attempt]);

    const retry = useCallback(() => {
        try {
            sessionStorage.removeItem(SESSION_GUARD);
        } catch {
            /* private mode */
        }
        attempt();
    }, [attempt]);

    if (phase === 'error') {
        return (
            <main className="min-h-screen grid place-items-center bg-surface dark:bg-surface-dark px-6">
                <div className="max-w-md text-center space-y-4">
                    <h1 className="text-lg font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </h1>
                    <p className="text-sm text-text/60 dark:text-text-dark/60">
                        {t(`errors.${guestError}`)}
                    </p>
                    <div className="flex items-center justify-center gap-3">
                        <button
                            type="button"
                            onClick={retry}
                            className="px-4 py-2 rounded-md text-sm bg-text text-white dark:bg-white dark:text-black"
                        >
                            {t('retry')}
                        </button>
                        <Link
                            href={ROUTES.AUTH_REGISTER}
                            className="px-4 py-2 rounded-md text-sm border border-border dark:border-border-dark text-text dark:text-text-dark"
                        >
                            {t('signUp')}
                        </Link>
                    </div>
                </div>
            </main>
        );
    }

    return (
        <main className="min-h-screen grid place-items-center bg-surface dark:bg-surface-dark">
            <div className="flex flex-col items-center gap-4" role="status" aria-live="polite">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-text dark:border-border-dark dark:border-t-white" />
                <p className="text-sm text-text/60 dark:text-text-dark/60">{t('starting')}</p>
            </div>
        </main>
    );
}
