import { getWorkCapabilities } from '@ever-works/contracts';
import { entrySlug } from './site-content.normalize';
import { isSafePostSlug } from './web-template.render';

type NamedEntry = { readonly slug?: string; readonly name?: string };

/** The slug an entry is published under: an older item may carry one the template cannot use as a file name. */
export function publishedSlugOf(entry: NamedEntry): string {
    const isUsable = Boolean(entry.slug) && isSafePostSlug(entry.slug);
    if (isUsable) {
        return entry.slug;
    }
    return entrySlug(entry.name ?? '');
}

/** Whether an item of this kind of Work is a page of the Work's own site, which needs no outside link. */
export function isPublishedOnOwnSite(kind?: string | null): boolean {
    return getWorkCapabilities(kind).items.sitePath !== undefined;
}

/** Where a post, page or article is on the Work's own site; nothing for the items of any other kind. */
export function sitePathOf(kind: string | null | undefined, entry: NamedEntry): string | undefined {
    const { sitePath } = getWorkCapabilities(kind).items;
    if (sitePath === undefined) {
        return undefined;
    }
    return `${sitePath}/${publishedSlugOf(entry)}`;
}
