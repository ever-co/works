import { expect, it, vi } from 'vitest';

const { setRedirectCookie } = vi.hoisted(() => ({ setRedirectCookie: vi.fn() }));
vi.mock('@/lib/auth/cookies', () => ({ setRedirectCookie }));

import { returnToOnboardingAfterSignUp } from './sign-up';

it('stores the start page as the place to go on after signing up, without the prompt', async () => {
    await returnToOnboardingAfterSignUp();

    expect(setRedirectCookie).toHaveBeenCalledExactlyOnceWith('/onboarding');
});
