import { describe, expect, it } from 'vitest';

import {
	EVENT_SOURCE_FAILURE_METADATA_KEY,
	EVENT_SOURCE_FAILURE_REASONS,
	eventSourceFailureLeavesAPart,
	eventSourceFailureNeedsAttention,
	readEventSourceFailure,
	type EventSourceFailure
} from '../event-source-failure.types.js';

const failure: EventSourceFailure = {
	reason: 'unreachable',
	count: 4,
	firstFailedAt: '2026-12-17T08:05:00.000Z',
	lastFailedAt: '2026-12-17T08:20:00.000Z',
	lastReadAt: '2026-12-17T08:00:00.000Z'
};

const metadataWith = (stored: unknown) => ({ [EVENT_SOURCE_FAILURE_METADATA_KEY]: stored });

describe('readEventSourceFailure', () => {
	it('reads what was stored beside other keys', () => {
		expect(readEventSourceFailure({ version: 1, ...metadataWith(failure) })).toEqual(failure);
	});

	it.each([
		['no metadata', undefined],
		['null', null],
		['nothing stored', { version: 1 }],
		['a text', metadataWith('failed')],
		['no count', metadataWith({ ...failure, count: undefined })],
		['a count of zero', metadataWith({ ...failure, count: 0 })],
		['no first date', metadataWith({ ...failure, firstFailedAt: undefined })],
		['a last date that is none', metadataWith({ ...failure, lastFailedAt: 'yesterday' })]
	])('answers null for %s', (_name, metadata) => {
		expect(readEventSourceFailure(metadata)).toBeNull();
	});

	it('takes a reason it does not know as "failed"', () => {
		expect(readEventSourceFailure(metadataWith({ ...failure, reason: 'new_reason' }))?.reason).toBe('failed');
	});

	it('knows whether the last failed pull still read a part of the source', () => {
		const inPart = readEventSourceFailure(metadataWith({ ...failure, lastPartReadAt: failure.lastFailedAt }));
		const earlier = readEventSourceFailure(metadataWith({ ...failure, lastPartReadAt: failure.firstFailedAt }));
		const never = readEventSourceFailure(metadataWith(failure));

		expect(eventSourceFailureLeavesAPart(inPart!)).toBe(true);
		expect(eventSourceFailureLeavesAPart(earlier!)).toBe(false);
		expect(eventSourceFailureLeavesAPart(never!)).toBe(false);
	});

	it('answers null as the last read of a source that never worked', () => {
		expect(readEventSourceFailure(metadataWith({ ...failure, lastReadAt: null }))?.lastReadAt).toBeNull();
	});
});

describe('eventSourceFailureNeedsAttention', () => {
	it('is quiet without a failure', () => {
		expect(eventSourceFailureNeedsAttention(null)).toBe(false);
		expect(eventSourceFailureNeedsAttention(undefined)).toBe(false);
	});

	it('speaks up at the first refused key', () => {
		expect(eventSourceFailureNeedsAttention({ ...failure, reason: 'credential_rejected', count: 1 })).toBe(true);
	});

	it.each(EVENT_SOURCE_FAILURE_REASONS.filter((reason) => reason !== 'credential_rejected'))(
		'waits for the third failed pull in a row with %s',
		(reason) => {
			expect(eventSourceFailureNeedsAttention({ ...failure, reason, count: 2 })).toBe(false);
			expect(eventSourceFailureNeedsAttention({ ...failure, reason, count: 3 })).toBe(true);
		}
	);
});
