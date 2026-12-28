import { getWorkCapabilities } from '@ever-works/contracts';

const SITE_ENTRIES = ['posts', 'pages', 'articles'] as const;

/** What the items of a Work are when each one is a page of the Work's own site. */
export type SiteEntry = (typeof SITE_ENTRIES)[number];

/** The site entries of a kind of Work, or null when its items link to an outside source. */
export function siteEntryOf(kind?: string | null): SiteEntry | null {
    const { sitePath, labelKey } = getWorkCapabilities(kind).items;
    if (sitePath === undefined) {
        return null;
    }
    return SITE_ENTRIES.find((entry) => entry === labelKey) ?? null;
}

/** What the slug of a title in another alphabet starts with, the same as for generated entries. */
export function slugPrefixOf(entry: SiteEntry | null): string {
    if (entry === null) {
        return 'item';
    }
    return 'post';
}
