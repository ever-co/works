import { describe, expect, it } from 'vitest';
import {
	isNeedsALookMessageCode,
	NEEDS_A_LOOK_MAX_FACT_LENGTH,
	NEEDS_A_LOOK_MAX_FACT_NAMES,
	normalizeNeedsALookMessage,
	type NeedsALookMessage
} from '../fleet-needs-a-look-message.types.js';
import { normalizeNeedsALookItem } from '../fleet-needs-a-look.types.js';

const DISK: NeedsALookMessage = {
	code: 'disk-critical',
	facts: { freeBytes: 6_442_450_944, floorBytes: 5_368_709_120, percent: 94 }
};

describe('normalizeNeedsALookMessage', () => {
	it('keeps a known code with its facts', () => {
		expect(normalizeNeedsALookMessage(DISK)).toEqual(DISK);
	});

	it('leaves out an optional fact that is missing or of the wrong type', () => {
		const facts = { freeBytes: 1, floorBytes: 2 };
		expect(normalizeNeedsALookMessage({ code: 'disk-critical', facts })).toEqual({
			code: 'disk-critical',
			facts
		});
		expect(normalizeNeedsALookMessage({ code: 'disk-critical', facts: { ...facts, percent: '94' } })).toEqual({
			code: 'disk-critical',
			facts
		});
	});

	it('refuses the message when a fact the sentence needs is missing or of the wrong type', () => {
		expect(normalizeNeedsALookMessage({ code: 'disk-critical', facts: { freeBytes: 1 } })).toBeNull();
		expect(
			normalizeNeedsALookMessage({
				code: 'disk-critical',
				facts: { freeBytes: Number.NaN, floorBytes: 2 }
			})
		).toBeNull();
		expect(normalizeNeedsALookMessage({ code: 'machine-failed', facts: { name: '  ' } })).toBeNull();
		expect(
			normalizeNeedsALookMessage({
				code: 'runs-failed',
				facts: { name: 'build-01', count: 2, more: 'no' }
			})
		).toBeNull();
	});

	it('refuses an unknown code, the name of an object member included', () => {
		for (const code of ['disk-melted', 'toString', '__proto__', '', 7, null]) {
			expect(isNeedsALookMessageCode(code)).toBe(false);
			expect(normalizeNeedsALookMessage({ code, facts: { name: 'build-01' } })).toBeNull();
		}
		expect(normalizeNeedsALookMessage(null)).toBeNull();
		expect(normalizeNeedsALookMessage('disk-low')).toBeNull();
		expect(normalizeNeedsALookMessage({ code: 'disk-low' })).toBeNull();
	});

	it('drops a fact the code does not name', () => {
		expect(
			normalizeNeedsALookMessage({
				code: 'machine-failed',
				facts: { name: 'build-01', account: 'jordan@example.com' }
			})
		).toEqual({ code: 'machine-failed', facts: { name: 'build-01' } });
	});

	it('clips a long text and a long list, and leaves an empty list out', () => {
		const message = normalizeNeedsALookMessage({
			code: 'agent-not-ready',
			facts: {
				name: 'x'.repeat(NEEDS_A_LOOK_MAX_FACT_LENGTH + 50),
				next: 'install',
				notInstalled: Array.from({ length: NEEDS_A_LOOK_MAX_FACT_NAMES + 5 }, (_, i) => `CLI ${i}`),
				signedOut: [],
				tooOld: ['', 4]
			}
		});
		expect(message?.code).toBe('agent-not-ready');
		if (message?.code !== 'agent-not-ready') return;
		expect(message.facts.name).toHaveLength(NEEDS_A_LOOK_MAX_FACT_LENGTH);
		expect(message.facts.notInstalled).toHaveLength(NEEDS_A_LOOK_MAX_FACT_NAMES);
		expect(message.facts).not.toHaveProperty('signedOut');
		expect(message.facts).not.toHaveProperty('tooOld');
	});
});

describe('the message of an item', () => {
	const item = {
		id: 'disk-low:n1',
		nodeId: 'n1',
		severity: 'critical',
		kind: 'disk-low',
		title: 'Disk is 94% full · 6 GiB left, the node stops at 5 GiB',
		detail: 'Below its floor the node refuses new work.',
		since: '2026-10-18T07:00:00.000Z'
	};

	it('stands next to the English sentence', () => {
		expect(normalizeNeedsALookItem({ ...item, message: DISK })).toEqual({ ...item, message: DISK });
	});

	it('never costs the row: a message nobody can read is left out, the sentence stays', () => {
		expect(normalizeNeedsALookItem({ ...item, message: { code: 'disk-melted', facts: {} } })).toEqual(item);
		expect(normalizeNeedsALookItem({ ...item, message: undefined })).toEqual(item);
	});
});
