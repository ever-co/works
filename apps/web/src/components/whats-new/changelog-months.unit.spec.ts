import { describe, expect, it } from 'vitest';
import type { ChangelogEntryDto } from '@ever-works/contracts/api';
import { groupByMonth } from './changelog-months';

function entry(slug: string, publishedAt: string, pinned = false): ChangelogEntryDto {
    return {
        slug,
        title: slug,
        body: 'What changed.',
        category: 'platform',
        kind: 'new',
        publishedAt,
        pinned,
        cta: null,
        isRead: true,
    };
}

describe('groupByMonth', () => {
    it('puts each entry under its month and keeps the order', () => {
        const groups = groupByMonth(
            [
                entry('third', '2026-09-04T12:00:00.000Z'),
                entry('second', '2026-09-02T12:00:00.000Z'),
                entry('first', '2026-08-28T12:00:00.000Z'),
            ],
            'en',
        );

        expect(groups.map((group) => group.month)).toEqual(['September 2026', 'August 2026']);
        expect(groups[0].entries.map((item) => item.slug)).toEqual(['third', 'second']);
    });

    it('reads the month in UTC, like the date on the card', () => {
        const [group] = groupByMonth([entry('late', '2026-08-31T23:30:00.000Z')], 'en');
        expect(group.month).toBe('August 2026');
    });

    it('writes the month in the language of the reader', () => {
        const [group] = groupByMonth([entry('one', '2026-08-28T12:00:00.000Z')], 'de');
        expect(group.month).toBe('August 2026');
        const [french] = groupByMonth([entry('one', '2026-08-28T12:00:00.000Z')], 'fr');
        expect(french.month).toBe('août 2026');
    });

    it('gives the pinned entry a place of its own above the months', () => {
        const groups = groupByMonth(
            [
                entry('pinned', '2026-07-01T12:00:00.000Z', true),
                entry('newest', '2026-09-04T12:00:00.000Z'),
            ],
            'en',
        );

        expect(groups.map((group) => group.month)).toEqual([null, 'September 2026']);
    });
});
