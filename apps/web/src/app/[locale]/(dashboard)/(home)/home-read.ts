import 'server-only';
import {
    HOME_BLOCK_IDS,
    keepHideableHomeBlocks,
    type HomeBlockId,
    type HomeHideableBlockId,
    type HomeSummaryDto,
} from '@ever-works/contracts';
import { getHomeSummaryAction } from '@/app/actions/dashboard/home';
import { homeAPI } from '@/lib/api/home';

export interface HomeRead {
    /** Null when the choice could not be read: every block is then shown and none can be hidden. */
    hiddenBlocks: HomeHideableBlockId[] | null;
    /** Null when the morning read failed. */
    summary: HomeSummaryDto | null;
}

/**
 * What the person has hidden, then the morning read of everything else, so a
 * hidden block costs nothing. Never rejects.
 */
export async function readHome(browserTimezone: string | null): Promise<HomeRead> {
    const hiddenBlocks = await readHiddenBlocks();
    const summary = await readSummary(browserTimezone, blocksToRead(hiddenBlocks));
    return { hiddenBlocks, summary };
}

async function readHiddenBlocks(): Promise<HomeHideableBlockId[] | null> {
    try {
        const preferences = await homeAPI.preferences();
        return keepHideableHomeBlocks(preferences.hiddenBlocks);
    } catch (error) {
        console.error('[dashboard] Home: GET /api/home/preferences failed', error);
        return null;
    }
}

/** Undefined asks for every block, the request Home makes for everybody who hides nothing. */
function blocksToRead(hiddenBlocks: HomeHideableBlockId[] | null): HomeBlockId[] | undefined {
    if (!hiddenBlocks || hiddenBlocks.length === 0) return undefined;
    const hidden = new Set<HomeBlockId>(hiddenBlocks);
    return HOME_BLOCK_IDS.filter((id) => !hidden.has(id));
}

async function readSummary(
    browserTimezone: string | null,
    blocks: HomeBlockId[] | undefined,
): Promise<HomeSummaryDto | null> {
    try {
        // No `tz` override: the profile timezone wins when set, and the browser's zone (cookie) is
        // only the hint for an account without one.
        return await getHomeSummaryAction(null, browserTimezone, blocks);
    } catch (error) {
        console.error('[dashboard] Home: GET /api/home/summary failed', error);
        return null;
    }
}
