'use server';

import { unstable_rethrow } from 'next/navigation';
import { authAPI } from '@/lib/api';
import { getAuthFromCookie } from '@/lib/auth';
import { setAuthAccessCookie } from '@/lib/auth/cookies';
import { ApiResponseError } from '@/lib/api/server-api';
import { NoAnswerError } from '@/lib/no-answer-error';

// The API's CreateAnonymousDto.correlationId is @IsUUID('4'); with
// forbidNonWhitelisted a non-UUID value 400s the whole mint. Only forward valid.
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Not exported: a `'use server'` module may only export async functions, so
// this result shape stays module-private (the client consumes it structurally).
interface StartAnonymousResult {
    success: boolean;
    reason?: 'throttled' | 'captcha' | 'unreachable' | 'error';
    /** With `throttled`: when the next start is allowed, if the API says so. */
    minutes?: number;
    userId?: string;
}

/** `400` answers that are the installation's fault: another try at the captcha changes nothing. */
const CAPTCHA_SET_UP_CODES = ['captcha_unavailable', 'captcha_not_configured'];

function minutesUntilNextStart(error: ApiResponseError): number | undefined {
    const seconds = error.details?.retryAfterSeconds;
    if (typeof seconds !== 'number' || seconds <= 0) return undefined;
    return Math.ceil(seconds / 60);
}

/** The gateway in front of the API answers these while the API itself is away. */
const AWAY_STATUSES = [502, 503, 504];

function isServerAway(error: unknown): boolean {
    if (error instanceof ApiResponseError) return AWAY_STATUSES.includes(error.statusCode);
    return error instanceof NoAnswerError;
}

export async function startAnonymousOnboarding(input: {
    captchaToken?: string;
    correlationId?: string;
}): Promise<StartAnonymousResult> {
    // Another tab may have started a guest or signed somebody in since the page was drawn. Their
    // session stays: a guest over it would put their Works out of reach.
    try {
        const current = await getAuthFromCookie();
        if (current) return { success: true, userId: current.id };
    } catch (error) {
        unstable_rethrow(error);
        return { success: false, reason: 'unreachable' };
    }

    const correlationId =
        input.correlationId && UUID_V4.test(input.correlationId) ? input.correlationId : undefined;

    try {
        const res = await authAPI.createAnonymous({
            captchaToken: input.captchaToken || undefined,
            correlationId,
        });
        // Persist the opaque anon token as the SAME encrypted httpOnly cookie the
        // login flow sets, so every downstream RSC fetch / server action is authed.
        await setAuthAccessCookie(res.access_token);
        return { success: true, userId: res.user.id };
    } catch (error) {
        if (error instanceof ApiResponseError) {
            if (error.statusCode === 429) {
                return {
                    success: false,
                    reason: 'throttled',
                    minutes: minutesUntilNextStart(error),
                };
            }
            const isSetUpFault = CAPTCHA_SET_UP_CODES.includes(error.code ?? '');
            if (error.statusCode === 400 && !isSetUpFault) {
                return {
                    success: false,
                    reason: 'captcha',
                };
            }
        }
        return {
            success: false,
            reason: isServerAway(error) ? 'unreachable' : 'error',
        };
    }
}
