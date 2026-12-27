import { beforeEach, describe, expect, it, vi } from 'vitest';

const { generateCall, updateCall } = vi.hoisted(() => ({
    generateCall: vi.fn(),
    updateCall: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getAuthFromCookie: vi.fn(async () => ({ id: 'user-1' })) }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('./oauth', () => ({
    checkGitProviderConnection: vi.fn(async () => ({ connected: true, username: 'example-user' })),
}));
vi.mock('@/lib/api', () => ({
    itemsGeneratorAPI: { generate: generateCall, update: updateCall },
    workAPI: { get: vi.fn(async () => ({ work: { gitProvider: 'github' } })) },
    gitProvidersAPI: { getOrganizations: vi.fn(async () => ({ organizations: [] })) },
}));
// The real one is `server-only`; same stand-in as the sibling action specs.
vi.mock('@/lib/api/server-api', () => ({
    ApiResponseError: class ApiResponseError extends Error {
        constructor(
            message: string,
            public readonly statusCode: number,
            public readonly code?: string,
            public readonly details?: Record<string, unknown>,
        ) {
            super(message);
            this.name = 'ApiResponseError';
        }
    },
}));

const page = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        getTranslations: async (namespace: string) =>
            createTranslator({
                locale: page.locale,
                messages: localeMessages(page.locale),
                namespace: namespace as 'actions.generator',
            }),
    };
});

import { rawText } from '@/lib/__tests__/locale-messages';
import { ApiResponseError } from '@/lib/api/server-api';
import { generateItems, updateItems } from './generator';

const NOT_AVAILABLE = 'One or more selected providers are not available.';
const SEARCH_NOT_SET_UP =
    'Default provider "Tavily" is not configured. Visit Settings → Plugins to set it up.';

function providerRefusal(): Error {
    return new ApiResponseError(NOT_AVAILABLE, 400, undefined, {
        message: NOT_AVAILABLE,
        providerErrors: { search: SEARCH_NOT_SET_UP },
    });
}

// French typography may put a non-breaking space before the colon, so the line comes from the catalog.
function providerLine(locale: string, message: string): string {
    const pattern = rawText(locale, 'onboarding.setup.console.providers.line');
    const provider = rawText(locale, 'onboarding.setup.console.providers.search');
    const withProvider = pattern.replace('{provider}', provider);
    return withProvider.replace('{message}', message);
}

const start = { name: 'AI coding agents', prompt: 'A directory of AI coding agents' };

describe('a generation that does not start', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        page.locale = 'en';
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('names each provider that is not set up when a generation is refused', async () => {
        generateCall.mockRejectedValue(providerRefusal());

        const result = await generateItems('work-1', start as never);

        expect(result).toEqual({
            success: false,
            error: [NOT_AVAILABLE, `Search: ${SEARCH_NOT_SET_UP}`].join('\n'),
        });
    });

    it('names each provider that is not set up when an update is refused, in the language of the page', async () => {
        page.locale = 'fr';
        updateCall.mockRejectedValue(providerRefusal());

        const result = await updateItems('work-1', { prompt: 'Add more agents' } as never);

        expect(result).toEqual({
            success: false,
            error: [NOT_AVAILABLE, providerLine('fr', SEARCH_NOT_SET_UP)].join('\n'),
        });
    });

    it('says in the language of the page that a generation is running already', async () => {
        page.locale = 'fr';
        const refusal = new ApiResponseError('Already generating', 409, 'GenerationInProgress');
        generateCall.mockRejectedValue(refusal);
        updateCall.mockRejectedValue(refusal);
        const answer = {
            success: false,
            error: rawText('fr', 'dashboard.workDetail.schedule.card.errors.generationRunning'),
            isGenerationRunning: true,
        };

        await expect(generateItems('work-1', start as never)).resolves.toEqual(answer);
        await expect(updateItems('work-1', {} as never)).resolves.toEqual(answer);
    });

    it('keeps the message of any other refusal as it is', async () => {
        generateCall.mockRejectedValue(new ApiResponseError('Work is already generating', 409));

        const result = await generateItems('work-1', start as never);

        expect(result).toEqual({ success: false, error: 'Work is already generating' });
    });
});
