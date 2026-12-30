import type { EventSourceFailureReason } from '../connections/event-source-failure.types.js';

/** How many days back a person can bring in items from a source that is connected already. */
export const SOURCE_BACKFILL_DAYS = [7, 30, 90] as const;

export type SourceBackfillDays = (typeof SOURCE_BACKFILL_DAYS)[number];

/** The longest position a run may be continued from. */
export const SOURCE_BACKFILL_CURSOR_MAX_CHARS = 8000;

/** What a refused run says in `code`. */
export const SOURCE_BACKFILL_ERROR_CODES = {
	notEnabled: 'source_not_enabled',
	notSupported: 'source_backfill_not_supported',
	running: 'source_backfill_running'
} as const;

export interface SourceBackfillSupport {
	/** False for a connector that can only read what is new. */
	supported: boolean;
	/** A run of this person for this source is under way. */
	running: boolean;
}

/** Why a run stopped before it was through. */
export type SourceBackfillStop = EventSourceFailureReason | 'not_configured';

/** A part of the source (a calendar, a database) that a run could not read while it read the rest. */
export interface SourceBackfillUnreadPart {
	/** Its name for the person, as it stands in the settings of the source. */
	part: string;
	/** What the service calls it, when the settings only hold its id. */
	name?: string;
	reason: EventSourceFailureReason;
}

export interface SourceBackfillResult {
	inserted: number;
	/** Items that were here before the run. */
	duplicates: number;
	/** Items that are malformed, too large, or left out by the operator's filter. */
	leftOut: number;
	/** True when nothing older is left in the days asked for, apart from the parts in `unreadParts`. */
	complete: boolean;
	/** Where the next run goes on. Only handed back as it is. */
	nextCursor?: string;
	stoppedBy?: SourceBackfillStop;
	/** Only present when there are any. */
	unreadParts?: SourceBackfillUnreadPart[];
}
