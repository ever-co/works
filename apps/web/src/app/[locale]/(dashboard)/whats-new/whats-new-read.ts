import 'server-only';
import { CHANGELOG_LIMITS, type ChangelogListResponseDto } from '@ever-works/contracts/api';
import { isEntrySlug, type WhatsNewView } from '@/components/whats-new/whats-new-address';
import { changelogAPI } from '@/lib/api/changelog';

interface FirstPage {
    /** `null` when the updates could not be loaded. */
    page: ChangelogListResponseDto | null;
    /** The slug of a link to an update this version does not have. */
    missingEntry: string | null;
}

function hasEntry(page: ChangelogListResponseDto, slug: string): boolean {
    return page.entries.some((entry) => entry.slug === slug);
}

/** Reads on from `first` until the list holds `slug`, or gives `null` at its end. */
async function readUntil(
    first: ChangelogListResponseDto,
    slug: string,
): Promise<ChangelogListResponseDto | null> {
    let page = first;
    while (!hasEntry(page, slug)) {
        if (!page.nextCursor) {
            return null;
        }
        const next = await changelogAPI.list({
            limit: CHANGELOG_LIMITS.pageSizeMax,
            cursor: page.nextCursor,
        });
        page = { ...next, entries: [...page.entries, ...next.entries] };
    }
    return page;
}

/**
 * The first page of a view. For a link to one update the list is read down to
 * that update, so the page can scroll to it.
 */
export async function readFirstPage(view: WhatsNewView): Promise<FirstPage> {
    try {
        const first = await changelogAPI.list({ category: view.category ?? undefined });
        if (view.entry === null) {
            return { page: first, missingEntry: null };
        }
        const page = isEntrySlug(view.entry) ? await readUntil(first, view.entry) : null;
        if (page === null) {
            return { page: first, missingEntry: view.entry };
        }
        return { page, missingEntry: null };
    } catch (error) {
        console.error("Failed to load the What's new page:", error);
        return { page: null, missingEntry: null };
    }
}
