import type { Work } from '@/lib/api/types-only';

/** A build that takes longer than this has stopped without telling anyone. */
export const LONGEST_SITE_BUILD_MS = 60 * 60_000;

type WorkSite = Pick<Work, 'website' | 'appLauncher' | 'currentHealth' | 'lastRun'>;

function isFirstSiteBeingBuilt(work: WorkSite): boolean {
    const hasNeverBeenLive = work.appLauncher?.live === false;
    const isBeingBuilt = work.currentHealth?.deployment.readiness === 'pending';
    if (!hasNeverBeenLive || !isBeingBuilt) return false;

    const startedAt = Date.parse(work.lastRun?.deployment?.startedAt ?? '');
    return Date.now() - startedAt < LONGEST_SITE_BUILD_MS;
}

/**
 * The address to offer for the published site of a Work.
 *
 * The API stores the address as soon as the host names it, minutes before the first site answers
 * there. During a later deployment the site before it goes on answering.
 */
export function workSiteAddress(work: WorkSite): string | null {
    if (!work.website || isFirstSiteBeingBuilt(work)) return null;
    return work.website;
}
