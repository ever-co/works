// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangelogEntryDto, ChangelogListResponseDto } from '@ever-works/contracts/api';

vi.mock('server-only', () => ({}));

const list = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/changelog', () => ({ changelogAPI: { list } }));

import { readFirstPage } from './whats-new-read';

function entry(slug: string): ChangelogEntryDto {
    return {
        slug,
        title: slug,
        body: 'What changed.',
        category: 'platform',
        kind: 'new',
        publishedAt: '2026-09-04T12:00:00.000Z',
        pinned: false,
        cta: null,
        isRead: true,
    };
}

function page(slugs: string[], nextCursor: string | null = null): ChangelogListResponseDto {
    return {
        entries: slugs.map(entry),
        nextCursor,
        total: 3,
        unreadCount: 0,
        categoriesWithEntries: ['platform'],
    };
}

describe("the first page of What's new", () => {
    beforeEach(() => {
        list.mockReset();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('reads the filtered list once', async () => {
        list.mockResolvedValue(page(['newest']));

        const result = await readFirstPage({ category: 'costs', entry: null });

        expect(list).toHaveBeenCalledExactlyOnceWith({ category: 'costs' });
        expect(result).toEqual({ page: page(['newest']), missingEntry: null });
    });

    it('reads down to the update a link names', async () => {
        list.mockResolvedValueOnce(page(['newest'], 'newest'));
        list.mockResolvedValueOnce(page(['middle'], 'middle'));
        list.mockResolvedValueOnce(page(['oldest']));

        const result = await readFirstPage({ category: null, entry: 'middle' });

        expect(list).toHaveBeenCalledTimes(2);
        expect(result.page?.entries.map((item) => item.slug)).toEqual(['newest', 'middle']);
        expect(result.page?.nextCursor).toBe('middle');
        expect(result.missingEntry).toBeNull();
    });

    it('names an update this version does not have, and keeps the list', async () => {
        list.mockResolvedValue(page(['newest']));

        const result = await readFirstPage({ category: null, entry: 'from-a-newer-version' });

        expect(result.missingEntry).toBe('from-a-newer-version');
        expect(result.page).toEqual(page(['newest']));
    });

    it('does not search the list for something that cannot be an update', async () => {
        list.mockResolvedValue(page(['newest'], 'newest'));

        const result = await readFirstPage({ category: null, entry: '../../etc' });

        expect(list).toHaveBeenCalledTimes(1);
        expect(result.missingEntry).toBe('../../etc');
    });

    it('says the updates could not be loaded instead of failing the page', async () => {
        list.mockRejectedValue(new Error('down'));

        const result = await readFirstPage({ category: null, entry: 'newest' });

        expect(result).toEqual({ page: null, missingEntry: null });
    });
});
