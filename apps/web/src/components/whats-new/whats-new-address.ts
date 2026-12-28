import {
    CHANGELOG_SLUG_PATTERN,
    isChangelogCategory,
    type ChangelogCategory,
} from '@ever-works/contracts/api';
import { ROUTES } from '@/lib/constants';

/** What the address of the What's new page asks for. */
export interface WhatsNewView {
    /** `null` for All. */
    category: ChangelogCategory | null;
    /** The entry a link points at, as written in the address. */
    entry: string | null;
}

/**
 * Reads `?category=` and `?entry=`. An unknown category means All. A link to
 * one entry always opens the whole list, so a filter can never hide the entry.
 */
export function readWhatsNewView(
    category: string | null | undefined,
    entry: string | null | undefined,
): WhatsNewView {
    if (entry) {
        return { category: null, entry };
    }
    return { category: isChangelogCategory(category) ? category : null, entry: null };
}

/** Whether `slug` could name an entry at all; anything else is not worth asking for. */
export function isEntrySlug(slug: string): boolean {
    return CHANGELOG_SLUG_PATTERN.test(slug);
}

/** The link to one entry. It names no Organization, so it opens for everyone it is sent to. */
export function whatsNewEntryHref(slug: string): string {
    return `${ROUTES.DASHBOARD_WHATS_NEW}?entry=${encodeURIComponent(slug)}`;
}
