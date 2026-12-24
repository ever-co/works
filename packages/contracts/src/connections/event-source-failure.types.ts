import { CONNECTION_UNREACHABLE_AFTER_FAILURES } from './connection-health.types.js';

/** Why the last pull of an event source failed, in the words a person can act on. */
export const EVENT_SOURCE_FAILURE_REASONS = [
	/** The service refused the key or token. */
	'credential_rejected',
	/** The key is right, but it may not read what the pull asks for. */
	'permission_missing',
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
