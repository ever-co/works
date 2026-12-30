import type { ChangelogEntryDto } from '@ever-works/contracts/api';

export interface ChangelogMonthGroup {
    key: string;
    /** The heading in the reader's language; `null` for the pinned entry. */
    month: string | null;
    entries: ChangelogEntryDto[];
}

function monthName(publishedAt: string, locale: string): string {
    const format = new Intl.DateTimeFormat(locale, {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
    });
    return format.format(new Date(publishedAt));
}

/**
 * Splits a list that is already newest first into months. The pinned entry
 * leads the list whatever its date, so it gets a group of its own.
 */
export function groupByMonth(
    entries: readonly ChangelogEntryDto[],
    locale: string,
): ChangelogMonthGroup[] {
    const groups: ChangelogMonthGroup[] = [];
    for (const entry of entries) {
        const key = entry.pinned ? 'pinned' : entry.publishedAt.slice(0, 7);
        const current = groups.at(-1);
        if (current?.key === key) {
            current.entries.push(entry);
            continue;
        }
        const month = entry.pinned ? null : monthName(entry.publishedAt, locale);
        groups.push({ key, month, entries: [entry] });
    }
    return groups;
}
