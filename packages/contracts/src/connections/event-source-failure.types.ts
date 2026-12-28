import { CONNECTION_UNREACHABLE_AFTER_FAILURES } from './connection-health.types.js';

/** Why the last pull of an event source failed, in the words a person can act on. */
export const EVENT_SOURCE_FAILURE_REASONS = [
	/** The service refused the key or token. */
	'credential_rejected',
	/** The key is right, but it may not read what the pull asks for. */
	'permission_missing',
	/** The app is not in this channel any more, or the channel is gone. */
	'not_a_member',
	/** The service limits how often it can be asked. */
	'rate_limited',
	/** No answer, or an answer that the service itself has a problem. */
	'unreachable',
	'failed'
] as const;

export type EventSourceFailureReason = (typeof EVENT_SOURCE_FAILURE_REASONS)[number];

/**
 * The failed pulls of one person's event source since the last one that worked. It holds no text of
 * the service: that can contain anything and stays in the server log.
 */
export interface EventSourceFailure {
	reason: EventSourceFailureReason;
	/** Failed pulls in a row. */
	count: number;
	/** ISO 8601. */
	firstFailedAt: string;
	/** ISO 8601. */
	lastFailedAt: string;
	/** ISO 8601 of the last pull that worked, `null` when none ever did. */
	lastReadAt: string | null;
	/** ISO 8601 of the last failed pull that still read a part of the source, for example one of two channels. */
	lastPartReadAt?: string;
}

/** The key under which `user_plugins.metadata` holds an {@link EventSourceFailure}. */
export const EVENT_SOURCE_FAILURE_METADATA_KEY = 'eventSourceFailure';

function isReason(value: unknown): value is EventSourceFailureReason {
	return typeof value === 'string' && (EVENT_SOURCE_FAILURE_REASONS as readonly string[]).includes(value);
}

function isDate(value: unknown): value is string {
	return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

/** The failure a plugin's `metadata` holds, or `null` when it holds none that can be read. */
export function readEventSourceFailure(
	metadata: Record<string, unknown> | null | undefined
): EventSourceFailure | null {
	const stored = metadata?.[EVENT_SOURCE_FAILURE_METADATA_KEY];
	if (!stored || typeof stored !== 'object') return null;

	const { reason, count, firstFailedAt, lastFailedAt, lastReadAt, lastPartReadAt } = stored as Record<
		string,
		unknown
	>;
	if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) return null;
	if (!isDate(firstFailedAt) || !isDate(lastFailedAt)) return null;

	return {
		reason: isReason(reason) ? reason : 'failed',
		count,
		firstFailedAt,
		lastFailedAt,
		lastReadAt: isDate(lastReadAt) ? lastReadAt : null,
		lastPartReadAt: isDate(lastPartReadAt) ? lastPartReadAt : undefined
	};
}

/** Whether a part of the source is still read although the pulls fail. */
export function eventSourceFailureLeavesAPart(failure: EventSourceFailure): boolean {
	return failure.lastPartReadAt === failure.lastFailedAt;
}

/**
 * Whether a person should hear about it. A refused key does not mend itself, so once is enough.
 * Anything else can be a short trouble and counts from the third failed pull in a row.
 */
export function eventSourceFailureNeedsAttention(failure: EventSourceFailure | null | undefined): boolean {
	if (!failure) return false;
	if (failure.reason === 'credential_rejected') return true;
	return failure.count >= CONNECTION_UNREACHABLE_AFTER_FAILURES;
}

/**
 * A part of an event source (an object type, a calendar, a database) that could not be read while the
 * rest of the source was.
 */
export interface EventSourceUnreadPart {
	/** Its name for the person, as it stands in the settings of the source. */
	part: string;
	/** What the service calls it, when the settings only hold its id. */
	name?: string;
	reason: EventSourceFailureReason;
	/** Failed reads in a row. */
	count: number;
	/** ISO 8601. */
	firstFailedAt: string;
	/** ISO 8601. */
	lastFailedAt: string;
	/** Where its next read starts, so that nothing is missed when it can be read again. */
	start: { since: string; backfill: boolean };
	/** Whether it failed in the sweep that is still running. */
	failedInThisSweep: boolean;
}

/** The key under which `user_plugins.metadata` holds a list of {@link EventSourceUnreadPart}. */
export const EVENT_SOURCE_UNREAD_PARTS_METADATA_KEY = 'eventSourceUnreadParts';

function readUnreadPart(stored: unknown): EventSourceUnreadPart | null {
	if (!stored || typeof stored !== 'object') return null;

	const { part, name, reason, count, firstFailedAt, lastFailedAt, start, failedInThisSweep } = stored as Record<
		string,
		unknown
	>;
	if (typeof part !== 'string' || !part) return null;
	if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) return null;
	if (!isDate(firstFailedAt) || !isDate(lastFailedAt)) return null;
	if (!start || typeof start !== 'object') return null;

	const { since, backfill } = start as Record<string, unknown>;
	if (!isDate(since)) return null;

	const hasName = typeof name === 'string' && name.length > 0;
	return {
		part,
		...(hasName ? { name } : {}),
		reason: isReason(reason) ? reason : 'failed',
		count,
		firstFailedAt,
		lastFailedAt,
		start: { since, backfill: backfill === true },
		failedInThisSweep: failedInThisSweep === true
	};
}

/** The unread parts a plugin's `metadata` holds. An entry that can't be read is left out. */
export function readEventSourceUnreadParts(
	metadata: Record<string, unknown> | null | undefined
): EventSourceUnreadPart[] {
	const stored = metadata?.[EVENT_SOURCE_UNREAD_PARTS_METADATA_KEY];
	if (!Array.isArray(stored)) return [];
	return stored.map(readUnreadPart).filter((part) => part !== null);
}

/** A part can be away for a moment, so a person hears about it from the third failed read in a row. */
export function eventSourceUnreadPartNeedsAttention(part: EventSourceUnreadPart): boolean {
	return part.count >= CONNECTION_UNREACHABLE_AFTER_FAILURES;
}
