import { beforeEach, describe, expect, it, vi } from 'vitest';

const { openSharedView } = vi.hoisted(() => ({ openSharedView: vi.fn() }));

vi.mock('@/lib/api/public-shared-view', () => ({ openSharedView }));
vi.mock('next-intl/server', () => ({
    getTranslations: async (namespace: string) => (key: string) => `${namespace}.${key}`,
}));
vi.mock('next/navigation', () => ({
    notFound: () => {
        throw new Error('NOT_FOUND');
    },
}));
vi.mock('@/components/share/PublishedView', () => ({ PublishedView: () => null }));

import SharedViewPage, { generateMetadata } from './page';

const TOKEN = 'tok-secret-123';
const page = { params: Promise.resolve({ token: TOKEN }) };

function openedView(searchIndexable: boolean) {
    return {
        kind: 'ok',
        value: {
            session: {
                viewSession: 'session-1',
                expiresAt: '2026-09-14T12:15:00.000Z',
                searchIndexable,
                sections: { board: true, knowledge: false },
            },
            board: { kind: 'ok', value: { workspaceName: 'Northwind Studio' } },
        },
    };
}

describe('/share/[token]', () => {
    beforeEach(() => {
        openSharedView.mockReset();
    });

    it('keeps search engines out until the owner allows them', async () => {
        openSharedView.mockResolvedValue(openedView(false));
        const closed = await generateMetadata(page);
        expect(closed).toMatchObject({
            title: 'Northwind Studio',
            referrer: 'no-referrer',
            robots: { index: false, follow: false },
        });

        openSharedView.mockResolvedValue(openedView(true));
        const allowed = await generateMetadata(page);
        expect(allowed.robots).toBeUndefined();
        expect(allowed.referrer).toBe('no-referrer');
    });

    it('answers 404 for a link that is not active, and says nothing about the reason', async () => {
        openSharedView.mockResolvedValue({ kind: 'notActive' });

        await expect(SharedViewPage(page)).rejects.toThrow('NOT_FOUND');
        expect(await generateMetadata(page)).toMatchObject({
            title: 'share.notActive.title',
            robots: { index: false },
        });
    });

    it('opens the page without a board when the API refuses the visit for now', async () => {
        openSharedView.mockResolvedValue({ kind: 'throttled' });
        const element = await SharedViewPage(page);
        expect(element.props).toMatchObject({
            viewSession: null,
            board: null,
            problem: 'throttled',
        });
    });
});
