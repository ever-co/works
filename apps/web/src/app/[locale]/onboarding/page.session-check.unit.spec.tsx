import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getAuthFromRequest: vi.fn(), getProfile: vi.fn() }));

vi.mock('next-intl/server', () => ({ getLocale: async () => 'en' }));
vi.mock('@/i18n/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/auth/middleware', () => ({ getAuthFromRequest: mocks.getAuthFromRequest }));
vi.mock('@/lib/auth/cookies', () => ({ removeAuthAccessCookies: vi.fn() }));
vi.mock('@/lib/auth/ever-id-signed-out', () => ({ rememberEverIdSignOut: vi.fn() }));
vi.mock('@/lib/api', () => ({ authAPI: { getProfile: mocks.getProfile } }));
vi.mock('@/lib/api/server-api', () => ({
    ApiResponseError: class ApiResponseError extends Error {
        constructor(
            message: string,
            readonly statusCode: number,
        ) {
            super(message);
        }
    },
}));
vi.mock('@/lib/feature-flags/demo', () => ({ getDemoConfig: async () => ({ enabled: false }) }));
vi.mock('@/lib/api/plugins', () => ({ pluginsAPI: { list: vi.fn() } }));
vi.mock('@/lib/api/onboarding', () => ({
    onboardingAPI: { getState: vi.fn(), getCatalog: vi.fn() },
}));
vi.mock('@/lib/api/ever-connect', () => ({ everConnectAPI: {} }));
vi.mock('@/lib/anonymous/save-account-strip', () => ({ getSaveAccountStripForRequest: vi.fn() }));
vi.mock('./onboarding-page-client', () => ({ OnboardingPageClient: () => null }));
vi.mock('./anonymous-bootstrap', () => ({ AnonymousOnboardingBootstrap: () => null }));

import { ApiResponseError } from '@/lib/api/server-api';
import OnboardingPage from './page';
import { AnonymousOnboardingBootstrap } from './anonymous-bootstrap';
import { OnboardingNoAnswer } from './onboarding-no-answer';

/** The bootstrap makes a temporary account, and its session replaces the one the person has. */
describe('OnboardingPage for a person with a session', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        mocks.getAuthFromRequest.mockResolvedValue({
            isAuthenticated: true,
            isExpired: false,
            isOpaqueToken: true,
            token: 'opaque-session-token',
        });
    });

    it.each([
        ['does not answer', new TypeError('fetch failed')],
        ['is being restarted', new ApiResponseError('Bad gateway', 502)],
    ])('says so and starts no guest session when the API %s', async (_case, error) => {
        mocks.getProfile.mockRejectedValue(error);

        const page = (await OnboardingPage()) as { type: unknown };

        expect(page.type).toBe(OnboardingNoAnswer);
    });

    it('starts a guest session when the API says that the session has ended', async () => {
        mocks.getProfile.mockRejectedValue(new ApiResponseError('Unauthorized', 401));

        const page = (await OnboardingPage()) as { type: unknown };

        expect(page.type).toBe(AnonymousOnboardingBootstrap);
    });
});
