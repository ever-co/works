import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const { listDecisions, list, get } = vi.hoisted(() => ({
    listDecisions: vi.fn(),
    list: vi.fn(),
    get: vi.fn(),
}));

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/api/inbox', () => ({ inboxAPI: { listDecisions, list, get } }));
vi.mock('@/lib/api/load-error-text', () => ({ loadErrorText: async () => 'failed' }));
vi.mock('@/components/inbox', () => ({
    InboxClient: ({ linked }: { linked: unknown }) => (
        <p data-testid="linked">{JSON.stringify(linked)}</p>
    ),
    InboxDecisionsClient: ({ decisions, linked }: { decisions: Row[]; linked: unknown }) => (
        <>
            <p data-testid="decisions">{decisions.map((row) => row.id).join(',')}</p>
            <p data-testid="linked">{JSON.stringify(linked)}</p>
        </>
    ),
}));

import InboxPage from './page';

type Row = { id: string };

function answer(ids: string[], nextCursor: string | null) {
    const meta = { total: 40, openCount: 40, blockingCount: 0, lastRaisedAt: null, nextCursor };
    return { data: ids.map((id) => ({ id })), meta };
}

async function openPage(params: Record<string, string>) {
    render(await InboxPage({ searchParams: Promise.resolve(params) }));
    return JSON.parse(screen.getByTestId('linked').textContent ?? 'null');
}

describe('InboxPage: a link to one decision', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        listDecisions.mockResolvedValueOnce(answer(['a', 'b'], 'next'));
    });

    it('hands over an open decision that the first page does not hold, whatever filters are on', async () => {
        get.mockResolvedValue({ id: 'old', status: 'open' });
        listDecisions.mockResolvedValueOnce(answer(['old'], null));

        const linked = await openPage({ view: 'decisions', id: 'old', kind: 'approval' });

        expect(linked).toEqual({ id: 'old', state: 'shown', decision: { id: 'old' } });
        expect(screen.getByTestId('decisions')).toHaveTextContent('a,b');
        expect(listDecisions).toHaveBeenLastCalledWith({ tab: 'open', id: 'old', limit: 1 });
    });

    it('reads nothing more when the linked decision is on the first page', async () => {
        expect(await openPage({ view: 'decisions', id: 'b' })).toBeNull();
        expect(listDecisions).toHaveBeenCalledTimes(1);
        expect(get).not.toHaveBeenCalled();
    });

    it('says when it was answered', async () => {
        const answeredAt = '2026-12-20T09:00:00.000Z';
        get.mockResolvedValue({ id: 'old', status: 'answered', answeredAt });

        const linked = await openPage({ view: 'decisions', id: 'old' });

        expect(linked).toEqual({ id: 'old', state: 'answered', answeredAt });
    });

    it('shows an answered one in the Answered tab', async () => {
        get.mockResolvedValue({ id: 'old', status: 'answered', answeredAt: null });
        listDecisions.mockResolvedValueOnce(answer(['old'], null));

        const linked = await openPage({ view: 'decisions', tab: 'answered', id: 'old' });

        expect(linked).toMatchObject({ state: 'shown' });
    });

    it('says that one is archived', async () => {
        get.mockResolvedValue({ id: 'old', status: 'archived' });
        expect(await openPage({ view: 'decisions', id: 'old' })).toMatchObject({
            state: 'archived',
        });
    });

    it('says that a missing one is gone', async () => {
        get.mockResolvedValue(null);
        expect(await openPage({ view: 'decisions', id: 'old' })).toMatchObject({ state: 'gone' });
    });

    it('does not call a failed read a missing decision', async () => {
        get.mockRejectedValue(new Error('down'));
        expect(await openPage({ view: 'decisions', id: 'old' })).toMatchObject({ state: 'failed' });
    });
});

describe('InboxPage: a link to one message', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        list.mockResolvedValue({ data: [{ id: 'a' }], meta: { unreadCount: 0 } });
    });

    it('hands over a message that is not among the rows', async () => {
        get.mockResolvedValue({ id: 'old', status: 'archived' });
        expect(await openPage({ id: 'old' })).toMatchObject({
            state: 'shown',
            item: { id: 'old' },
        });
    });

    it('says that a missing one is gone', async () => {
        get.mockResolvedValue(null);
        expect(await openPage({ id: 'old' })).toEqual({ id: 'old', state: 'gone' });
    });
});
