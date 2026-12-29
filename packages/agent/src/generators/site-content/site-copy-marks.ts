import { createHash } from 'node:crypto';
import type { SiteContentProfile } from './generation-profile';
import { buildSiteFooter } from './site-content.normalize';
import type { SiteContent } from './site-content.types';

/** The copy by its parts, the top level of `site.yml`. A person may have added or removed some. */
export type SiteCopy = Record<string, unknown>;

/**
 * What a run remembers of the copy it wrote: a hash of each part. A stored part that no longer
 * matches was changed, added or removed by a person after that run.
 */
export type SiteCopyMarks = Record<string, string>;

/** What a run leaves of the stored copy. */
export interface KeptSiteCopy {
    copy: SiteCopy;
    parts: string[];
    /** The marks of the run that wrote the copy, or null when nobody can tell what that run wrote. */
    marks: SiteCopyMarks | null;
}

/** The platform writes these on every run: they hold no text of a person. */
const PLATFORM_PARTS: ReadonlySet<string> = new Set(['version', 'kind']);

/** The parts under the names the Home page tab gives them. */
const PART_NAMES: ReadonlyMap<string, string> = new Map<keyof SiteContent, string>([
    ['name', 'Site name'],
    ['domain', 'Domain'],
    ['tagline', 'Tagline'],
    ['description', 'Description'],
    ['author', 'Author'],
    ['nav', 'Menu'],
    ['cta', 'Menu button'],
    ['hero', 'Top of the page'],
    ['logos', 'Logos'],
    ['features', 'Features'],
    ['steps', 'Steps'],
    ['pricing', 'Plans'],
    ['testimonials', 'Testimonials'],
    ['faq', 'Questions and answers'],
    ['finalCta', 'Closing call to action'],
    ['about', 'About page'],
    ['footer', 'Footer'],
]);

/** The same value with its keys in one order: a line moved in the file is no change. */
function withOrderedKeys(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(withOrderedKeys);
    }
    if (!value || typeof value !== 'object') {
        return value;
    }
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return Object.fromEntries(keys.map((key) => [key, withOrderedKeys(record[key])]));
}

function hashOf(value: unknown): string {
    const text = JSON.stringify(withOrderedKeys(value)) ?? '';
    return createHash('sha256').update(text).digest('hex');
}

/** One hash for each part of the copy. */
export function markSiteCopy(copy: SiteCopy): SiteCopyMarks {
    const parts = Object.entries(copy).filter(([part]) => !PLATFORM_PARTS.has(part));
    return Object.fromEntries(parts.map(([part, value]) => [part, hashOf(value)]));
}

/** The parts of the copy that are not what the marks say, a removed part included. */
export function changedParts(copy: SiteCopy, marks: SiteCopyMarks): string[] {
    const now = markSiteCopy(copy);
    const parts = new Set([...Object.keys(marks), ...Object.keys(now)]);
    return [...parts].filter((part) => now[part] !== marks[part]);
}

/** Only the kept parts of the stored copy, for the model that writes the others. */
export function keptPartsOf(kept: KeptSiteCopy): SiteCopy {
    const parts = kept.parts.filter((part) => kept.copy[part] !== undefined);
    return Object.fromEntries(parts.map((part) => [part, kept.copy[part]]));
}

/** The generated copy with the kept parts as they are stored; a part a person removed stays away. */
export function mergeKeptParts(
    generated: SiteCopy,
    kept: KeptSiteCopy,
    profile: SiteContentProfile,
): SiteCopy {
    const next = new Map(Object.entries(generated));
    for (const part of kept.parts) {
        if (kept.copy[part] === undefined) {
            next.delete(part);
        } else {
            next.set(part, kept.copy[part]);
        }
    }

    // The footer carries the site's name.
    const name = next.get('name');
    const isFooterWritten = next.has('footer') && !kept.parts.includes('footer');
    if (isFooterWritten && kept.parts.includes('name') && typeof name === 'string') {
        next.set('footer', buildSiteFooter(profile, name));
    }
    return Object.fromEntries(next);
}

/**
 * What the next run compares with: the marks of what this run wrote, and for a kept part the mark
 * it had, so that it still counts as changed.
 */
export function marksAfter(copy: SiteCopy, kept: KeptSiteCopy | null): SiteCopyMarks {
    const marks = markSiteCopy(copy);
    if (!kept) {
        return marks;
    }
    const keptParts = new Set(kept.parts);
    const ownMarks = Object.entries(marks).filter(([part]) => !keptParts.has(part));
    const earlierMarks = Object.entries(kept.marks ?? {}).filter(([part]) => keptParts.has(part));
    return Object.fromEntries([...ownMarks, ...earlierMarks]);
}

/** The parts by the names a person knows, such as "Plans, About page". */
export function namePartsForPeople(parts: readonly string[]): string[] {
    return parts.map((part) => PART_NAMES.get(part) ?? part);
}
