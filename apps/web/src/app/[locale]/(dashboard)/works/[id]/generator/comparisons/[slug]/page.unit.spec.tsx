import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '@/lib/constants';

const { serverFetch, serverMutation } = vi.hoisted(() => ({
    serverFetch: vi.fn(),
    serverMutation: vi.fn(),
}));

vi.mock('@/lib/api/server-api', () => ({
    serverFetch,
    serverMutation,
    ApiResponseError: class ApiResponseError extends Error {},
}));
vi.mock('@/lib/api', async () => ({ workAPI: (await import('@/lib/api/work')).workAPI }));
vi.mock('@/components/works/detail/comparisons/ComparisonDetailClient', () => ({
    ComparisonDetailClient: () => null,
}));
vi.mock('next/navigation', () => ({
    notFound: () => {
        throw new Error('not found');
    },
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));

import { workAPI } from '@/lib/api/work';
import ComparisonDetailPage from './page';

const SLUGS = ['atlas-vs-globe', 'c#-vs-c++', 'maps/europe', 'what?', '100%', 'メモ'];

function apiPathOf(endpoint: string): string {
    return new URL(`https://api.example.com/api${endpoint}`).pathname;
}

/** A page gets the part of its address as the browser sent it, still encoded. */
async function openFromLink(slug: string) {
    const link = new URL(ROUTES.DASHBOARD_WORK_COMPARISON('w1', slug), 'https://app.example.com');
    const part = link.pathname.split('/').at(-1) as string;
    return ComparisonDetailPage({ params: Promise.resolve({ id: 'w1', slug: part }) });
}

describe('one comparison', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        serverFetch.mockResolvedValue({ comparison: { title: 'Atlas or Globe' } });
        serverMutation.mockResolvedValue({ status: 'success' });
    });

    it.each(SLUGS)('opens "%s" from its link', async (slug) => {
        await openFromLink(slug);

        const path = apiPathOf(serverFetch.mock.calls[0][0]);
        expect(path).toBe(`/api/works/w1/comparisons/${encodeURIComponent(slug)}`);
    });

    it.each(SLUGS)('deletes "%s" and nothing else', async (slug) => {
        await workAPI.deleteComparison('w1', slug);

        const path = apiPathOf(serverMutation.mock.calls[0][0].endpoint);
        expect(path).toBe(`/api/works/w1/comparisons/${encodeURIComponent(slug)}`);
    });

    it('asks the API nothing for a slug that no address can carry', async () => {
        const open = ComparisonDetailPage({ params: Promise.resolve({ id: 'w1', slug: '..' }) });

        await expect(open).rejects.toThrow('not found');
        await expect(workAPI.deleteComparison('w1', '..')).rejects.toThrow(
            'cannot be part of an address',
        );
        expect(serverFetch).not.toHaveBeenCalled();
        expect(serverMutation).not.toHaveBeenCalled();
    });
});
