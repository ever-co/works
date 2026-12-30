'use server';

import { setRedirectCookie } from '@/lib/auth/cookies';
import { ROUTES } from '@/lib/constants';

/**
 * Registration and every kind of sign-in come back to the start page, as they do to an invitation.
 * The prompt is not part of it: it stays in the browser tab and never reaches a server log.
 */
export async function returnToOnboardingAfterSignUp(): Promise<void> {
    await setRedirectCookie(ROUTES.ONBOARDING);
}
