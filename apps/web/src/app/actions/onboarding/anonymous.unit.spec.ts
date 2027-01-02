import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    createAnonymous: vi.fn(),
    setAuthAccessCookie: vi.fn(),
    getAuthFromCookie: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/api', () => ({ authAPI: { createAnonymous: mocks.createAnonymous } }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: mocks.getAuthFromCookie }));
vi.mock('@/lib/auth/cookies', () => ({ setAuthAccessCookie: mocks.setAuthAccessCookie }));
vi.mock('@/lib/api/server-api', () => ({
    ApiResponseError: class ApiResponseError extends Error {
        constructor(
            message: string,
            public readonly statusCode: number,
            public readonly code?: string,
            public readonly details?: Record<string, unknown>,
        ) {
            super(message);
        }
    },
}));

import { ApiResponseError } from '@/lib/api/server-api';
import { NoAnswerError } from '@/lib/no-answer-error';
import { startAnonymousOnboarding } from './anonymous';

beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAuthFromCookie.mockResolvedValue(null);
    mocks.createAnonymous.mockResolvedValue({ access_token: 'guest-token', user: { id: 'g-1' } });
});

it('stores the session of the new guest', async () => {
    await expect(startAnonymousOnboarding({ captchaToken: 'token' })).resolves.toEqual({
        success: true,
        userId: 'g-1',
    });
    expect(mocks.setAuthAccessCookie).toHaveBeenCalledWith('guest-token');
});

it('leaves out a correlation id the API would refuse the whole start for', async () => {
    await startAnonymousOnboarding({ correlationId: 'not-a-uuid' });

    expect(mocks.createAnonymous).toHaveBeenCalledWith({
        captchaToken: undefined,
        correlationId: undefined,
    });
});

describe('a start that fails', () => {
    it.each([
        { answer: new ApiResponseError('limit', 429), reason: 'throttled' },
        { answer: new ApiResponseError('captcha', 400), reason: 'captcha' },
        {
            answer: new ApiResponseError('captcha', 400, 'captcha_expired'),
            reason: 'captcha',
        },
        {
            answer: new ApiResponseError('captcha', 400, 'captcha_not_configured'),
            reason: 'error',
        },
        { answer: new ApiResponseError('gateway', 502), reason: 'unreachable' },
        { answer: new NoAnswerError('no answer', new TypeError('x')), reason: 'unreachable' },
        { answer: new ApiResponseError('fault', 500), reason: 'error' },
    ])('says $reason', async ({ answer, reason }) => {
        mocks.createAnonymous.mockRejectedValue(answer);

        await expect(startAnonymousOnboarding({})).resolves.toEqual({ success: false, reason });
        expect(mocks.setAuthAccessCookie).not.toHaveBeenCalled();
    });
});

it('says when the next start is allowed, in whole minutes', async () => {
    const limit = new ApiResponseError('limit', 429, 'too_many_starts', { retryAfterSeconds: 61 });
    mocks.createAnonymous.mockRejectedValue(limit);

    await expect(startAnonymousOnboarding({})).resolves.toEqual({
        success: false,
        reason: 'throttled',
        minutes: 2,
    });
});

describe('a session that is already there', () => {
    it('is kept, whether it is a guest or a signed-in person', async () => {
        mocks.getAuthFromCookie.mockResolvedValue({ id: 'marie' });

        await expect(startAnonymousOnboarding({ captchaToken: 'token' })).resolves.toEqual({
            success: true,
            userId: 'marie',
        });
        expect(mocks.createAnonymous).not.toHaveBeenCalled();
        expect(mocks.setAuthAccessCookie).not.toHaveBeenCalled();
    });

    it('is not replaced by a guest while the API gives no answer', async () => {
        mocks.getAuthFromCookie.mockRejectedValue(new NoAnswerError('no answer', new Error()));

        await expect(startAnonymousOnboarding({})).resolves.toEqual({
            success: false,
            reason: 'unreachable',
        });
        expect(mocks.createAnonymous).not.toHaveBeenCalled();
    });

    it('makes room for a guest once the API refuses it', async () => {
        mocks.getAuthFromCookie.mockResolvedValue(null);

        await startAnonymousOnboarding({});

        expect(mocks.setAuthAccessCookie).toHaveBeenCalledWith('guest-token');
    });

    it('lets a redirect of the session check through', async () => {
        const redirect = Object.assign(new Error('NEXT_REDIRECT'), {
            digest: 'NEXT_REDIRECT;replace;/login;307;',
        });
        mocks.getAuthFromCookie.mockRejectedValue(redirect);

        await expect(startAnonymousOnboarding({})).rejects.toBe(redirect);
    });
});
