import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiResponseError } from '@/lib/api/server-api';
import { NoAnswerError } from '@/lib/no-answer-error';
import WorkLayout, { generateMetadata } from './layout';

const PAGE_NOT_FOUND = new Error('page not found');

const { getWork } = vi.hoisted(() => ({ getWork: vi.fn() }));

vi.mock('next/navigation', () => ({
    notFound: () => {
        throw PAGE_NOT_FOUND;
    },
}));
vi.mock('next-intl/server', () => ({
    getTranslations: async () => (key: string) => key,
}));
vi.mock('@/lib/api', () => ({
    workAPI: { get: getWork },
    gitProvidersAPI: { checkConnection: async () => null, list: async () => null },
}));
vi.mock('@/lib/api/agents', () => ({ agentsAPI: { list: async () => null } }));
vi.mock('@/components/works/detail/WorkLayoutClient', () => ({ WorkLayoutClient: () => null }));

const params = Promise.resolve({ id: 'work-1' });

function openWork() {
    return WorkLayout({ params, children: null });
}

describe('opening a Work', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('goes to the error page when the API fails', async () => {
        const failure = new ApiResponseError('failed', 500);
        getWork.mockRejectedValue(failure);

        await expect(openWork()).rejects.toBe(failure);
    });

    it('goes to the error page when the API does not answer', async () => {
        const lost = new NoAnswerError('no answer', new TypeError('fetch failed'));
        getWork.mockRejectedValue(lost);

        await expect(openWork()).rejects.toBe(lost);
        await expect(generateMetadata({ params })).resolves.toEqual({ title: 'work' });
    });

    it.each([
        ['does not exist', 404],
        ['belongs to somebody else', 403],
    ])('shows "Page not found" for a Work that %s', async (_case, status) => {
        getWork.mockRejectedValue(new ApiResponseError('refused', status));

        await expect(openWork()).rejects.toBe(PAGE_NOT_FOUND);
    });

    it('opens a Work that is there', async () => {
        const work = { id: 'work-1', name: 'Bakeries', kind: 'website', gitProvider: 'git' };
        getWork.mockResolvedValue({ work });

        const layout = await openWork();

        expect(layout.props.work).toBe(work);
    });
});
