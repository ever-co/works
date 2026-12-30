'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter, Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { CaptchaBox } from '@/components/onboarding/CaptchaBox';
import type { CaptchaAnswer } from '@/components/onboarding/ask-turnstile';
import { useTurnstile } from '@/components/onboarding/use-turnstile';
import { keepRunForNextAccount } from '@/components/onboarding/first-run-memory';
import { startAnonymousOnboarding } from '@/app/actions/onboarding/anonymous';
import { returnToOnboardingAfterSignUp } from '@/app/actions/onboarding/sign-up';
import {
    cameBackWithoutSession,
    clearGuestStartMark,
    handoffOf,
    markGuestStart,
} from '@/lib/anonymous/guest-start-mark';
import { loadNewVersion, PAGE_IS_LEAVING } from '@/lib/utils/load-new-version';

type Phase = 'starting' | 'error';

/** Why there is no guest session; a key of `onboarding.setup.guest.errors`. */
type GuestError =
    | 'throttled'
    | 'captcha'
    | 'blocked'
    | 'unsupported'
    | 'cookies'
    | 'session'
    | 'unreachable'
    | 'error';

interface Refusal {
    readonly reason: GuestError;
    /** With `throttled`: when the next start is allowed, if the server says so. */
    readonly minutes?: number;
}

/** How long the page may take to come back with the session; then the browser did not keep it. */
const SESSION_WAIT_MS = 20_000;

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
    } catch (error) {
        // The prompt is still in the address, so the new page starts with it.
        if (loadNewVersion(error)) return PAGE_IS_LEAVING;
        return { success: false, reason: 'unreachable' };
    }
}

/** Starts one guest: `null` once there is one, or why there is none. */
async function startGuest(answer: CaptchaAnswer): Promise<Refusal | null> {
    const corrId = readHashParam(window.location.hash, 'corrId');
    const result = await askForGuestSession({
        captchaToken: answer.token || undefined,
        correlationId: corrId || undefined,
    });
    if (result.success) return null;

    // An installation without a captcha needs no token, so the server decides first. Only when it
    // wants one does it matter that this browser cannot get it.
    const isCheckStopped = answer.failure === 'blocked' || answer.failure === 'unsupported';
    if (result.reason === 'captcha' && isCheckStopped) return { reason: answer.failure };
    return { reason: result.reason ?? 'error', minutes: result.minutes };
}

/** The new account goes on with this prompt. Not waited for: signing up works without it too. */
function keepPromptForSignUp(): void {
    keepRunForNextAccount(window.location);
    returnToOnboardingAfterSignUp().catch(() => undefined);
}

export function AnonymousOnboardingBootstrap() {
    const t = useTranslations('onboarding.setup.guest');
    const router = useRouter();
    const { solve, box } = useTurnstile();
    const [phase, setPhase] = useState<Phase>('starting');
    const [refusal, setRefusal] = useState<Refusal>({ reason: 'error' });
    // Guard against React StrictMode's dev double-mount (and any remount)
    // firing two mints and burning the throttle. Mirrors the magic-link
    // redeem client's `redeemedTokens` ref.
    const startedRef = useRef(false);
    // A second press while a start is under way must not start a second guest.
    const runningRef = useRef(false);
    const sessionWaitRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    const showError = useCallback((next: Refusal) => {
        runningRef.current = false;
        setRefusal(next);
        setPhase('error');
    }, []);

    useEffect(() => () => clearTimeout(sessionWaitRef.current), []);

    // Not in a transition: React holds back every state set inside an async one until it ends, so
    // "Try again" would show nothing and stay clickable while it runs.
    const start = useCallback(async () => {
        if (runningRef.current) return;
        runningRef.current = true;

        // Without cookies every start would make a guest whose session is lost at once.
        if (!navigator.cookieEnabled) {
            showError({ reason: 'cookies' });
            return;
        }

        const handoff = handoffOf(window.location.hash);
        const answer = await solve();
        if (answer.failure === 'cancelled') {
            runningRef.current = false;
            return;
        }
        const refused = await startGuest(answer);
        if (!refused) {
            markGuestStart(handoff);
            // Cookie is set. Re-render THIS url (hash preserved — refresh()
            // never touches the URL) so the server page takes the authed
            // branch and mounts the wizard, which reads #prompt from the hash.
            router.refresh();
            sessionWaitRef.current = setTimeout(
                () => showError({ reason: 'session' }),
                SESSION_WAIT_MS,
            );
            return;
        }
        clearGuestStartMark();
        showError(refused);
    }, [solve, router, showError]);

    useEffect(() => {
        if (startedRef.current) return;
        startedRef.current = true;
        // Deferred, so that the effect itself sets no state (react-hooks/set-state-in-effect).
        queueMicrotask(() => {
            if (cameBackWithoutSession(handoffOf(window.location.hash))) {
                showError({ reason: 'session' });
                return;
            }
            void start();
        });
    }, [start, showError]);

    const { reason, minutes } = refusal;
    const errorText =
        reason === 'throttled' && minutes
            ? t('errors.throttledFor', { minutes })
            : t(`errors.${reason}`);

    const retry = () => {
        clearGuestStartMark();
        setPhase('starting');
        void start();
    };

    return (
        <main className="min-h-screen grid place-items-center bg-surface dark:bg-surface-dark px-6">
            <div className="w-full max-w-md">
                {phase === 'error' ? (
                    <div className="text-center space-y-4">
                        <h1 className="text-lg font-semibold text-text dark:text-text-dark">
                            {t('title')}
                        </h1>
                        <p className="text-sm text-text/60 dark:text-text-dark/60">{errorText}</p>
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
                                onClick={keepPromptForSignUp}
                                className="px-4 py-2 rounded-md text-sm border border-border dark:border-border-dark text-text dark:text-text-dark"
                            >
                                {t('signUp')}
                            </Link>
                        </div>
                    </div>
                ) : (
                    <div
                        className="flex flex-col items-center gap-4"
                        role="status"
                        aria-live="polite"
                    >
                        <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-text dark:border-border-dark dark:border-t-white" />
                        <p className="text-sm text-text/60 dark:text-text-dark/60">
                            {t('starting')}
                        </p>
                    </div>
                )}
                {/* Stays mounted in both phases: a retry needs it before React has drawn again. */}
                <CaptchaBox box={box} className="mt-6" />
            </div>
        </main>
    );
}
