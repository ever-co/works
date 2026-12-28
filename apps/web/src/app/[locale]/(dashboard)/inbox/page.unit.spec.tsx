import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const listDecisions = vi.hoisted(() => vi.fn());

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/api/inbox', () => ({ inboxAPI: { listDecisions, list: vi.fn() } }));
vi.mock('@/lib/api/load-error-text', () => ({ loadErrorText: async () => 'failed' }));
vi.mock('@/components/inbox', () => ({
    InboxClient: () => null,
    InboxDecisionsClient: ({ decisions }: { decisions: Array<{ id: string }> }) => (
        <p data-testid="decisions">{decisions.map((row) => row.id).join(',')}</p>
    ),
}));

import InboxPage from './page';

function answer(ids: string[], nextCursor: string | null) {
    const meta = { total: 40, openCount: 40, blockingCount: 0, lastRaisedAt: null, nextCursor };
    return { data: ids.map((id) => ({ id })), meta };
}

async function openPage(id?: string): Promise<string | null> {
    render(await InboxPage({ searchParams: Promise.resolve({ view: 'decisions', id }) }));
    return screen.getByTestId('decisions').textContent;
}

describe('InboxPage: a link to one decision', () => {
    beforeEach(() => {
        listDecisions.mockReset();
    });

    it('puts the linked decision on top when it ranks below the first page', async () => {
        listDecisions.mockResolvedValueOnce(answer(['a', 'b'], 'next'));
        listDecisions.mockResolvedValueOnce(answer(['old'], null));

        expect(await openPage('old')).toBe('old,a,b');
        expect(listDecisions).toHaveBeenLastCalledWith(
            expect.objectContaining({ id: 'old', limit: 1 }),
        );
    });

    it('reads once when the linked decision is on the first page', async () => {
        listDecisions.mockResolvedValueOnce(answer(['a', 'b'], 'next'));
        expect(await openPage('b')).toBe('a,b');
        expect(listDecisions).toHaveBeenCalledTimes(1);
    });

    it('keeps the first page when the linked decision cannot be read', async () => {
        listDecisions.mockResolvedValueOnce(answer(['a', 'b'], 'next'));
        listDecisions.mockRejectedValueOnce(new Error('down'));
        expect(await openPage('gone')).toBe('a,b');
    });
});
