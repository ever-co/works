import { beforeEach, describe, expect, it, vi } from 'vitest';
import { englishTexts } from '@/lib/__tests__/english-texts';
import { rawText } from '@/lib/__tests__/locale-messages';

vi.mock('next/headers', () => ({
    headers: async () => new Headers({ [BROWSER_WORKSPACE_SCOPE_HEADER]: 'personal' }),
}));
vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        getTranslations: async (namespace: string) =>
            createTranslator({
                locale: 'de',
                messages: localeMessages('de'),
                namespace: namespace as 'api.errors',
            }),
    };
});
vi.mock('@/lib/feature-flags/demo', () => ({ getDemoConfig: vi.fn() }));
vi.mock('@/lib/auth/cookies', () => ({ getAuthAccessCookie: async () => 'access-token' }));
vi.mock('@/lib/constants', async (original) => ({
    ...(await original<typeof import('@/lib/constants')>()),
    API_URL: 'https://api.example',
}));

import { nextStepsFor } from '@/components/onboarding/generation-console';
import { BROWSER_WORKSPACE_SCOPE_HEADER } from '@/lib/workspace-scope';
import { quickCreateWorkAction } from './quick-create';

const t = englishTexts('onboarding.setup.console');
const fetchMock = vi.fn();

const body = {
    slug: 'ai-coding-agents-x1y2z3',
    name: 'AI coding agents',
    description: 'A directory of AI coding agents',
    prompt: 'A directory of AI coding agents',
};

beforeEach(() => {
    fetchMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', fetchMock);
});

/** Starts a Work on a German page and answers what the console shows for the refusal. */
async function startRefusedWith(status: number, answer: Record<string, unknown>) {
    const text = JSON.stringify({ statusCode: status, ...answer });
    fetchMock.mockResolvedValue(new Response(text, { status }));
    const result = await quickCreateWorkAction(body);
    const next = nextStepsFor(result.error ?? '', 'start-failed', t, undefined, result.code);
    return { error: result.error, next };
}

describe('a refused start, from the answer of the API to the hint', () => {
    it('asks to wait a minute after too many requests', async () => {
        const { error, next } = await startRefusedWith(429, {
            message: 'ThrottlerException: Too Many Requests',
        });

        expect(error).toBe(rawText('de', 'anonymousAccount.save.errors.tooManyAttempts'));
        expect(next).toEqual({ hint: t('hints.throttled'), actions: ['retry'] });
    });

    it('leads to the plugins when the Git provider is off', async () => {
        const { error, next } = await startRefusedWith(404, {
            message: 'Git provider not found: github',
            error: 'GitProviderNotFoundError',
        });

        expect(error).toBe(rawText('de', 'dashboard.gitProvider.errors.notAvailable'));
        expect(next).toEqual({ hint: t('hints.providers'), actions: ['plugins', 'retry'] });
    });

    it('keeps the hint of a refusal with a reason of its own', async () => {
        const { error, next } = await startRefusedWith(429, { message: 'Quota reached' });

        expect(error).toBe('Quota reached');
        expect(next).toEqual({ hint: t('hints.quota'), actions: ['dashboard'] });
    });
});
