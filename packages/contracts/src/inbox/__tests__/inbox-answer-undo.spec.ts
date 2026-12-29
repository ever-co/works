import { describe, expect, it } from 'vitest';
import {
	inboxAnswerStartedRunId,
	inboxAnswerUndo,
	INBOX_ANSWER_UNDO_WINDOW_MS,
	type InboxAnswerEffect
} from '../inbox-answer-undo.js';

const ANSWERED_AT = new Date('2026-12-28T09:00:00.000Z');
const RUN = 'run-2';

function effect(overrides: Partial<InboxAnswerEffect> = {}): InboxAnswerEffect {
	return { recordedAt: ANSWERED_AT.toISOString(), restart: 'none', ...overrides };
}

function undoAfter(seconds: number, input: { effect: InboxAnswerEffect | null; runBegan?: boolean }) {
	return inboxAnswerUndo({
		answeredAt: ANSWERED_AT,
		effect: input.effect,
		runBegan: input.runBegan ?? false,
		now: new Date(ANSWERED_AT.getTime() + seconds * 1000)
	});
}

describe('inboxAnswerUndo', () => {
	it('is open for ten minutes and closed from then on', () => {
		expect(INBOX_ANSWER_UNDO_WINDOW_MS).toBe(600_000);
		expect(undoAfter(599, { effect: effect() })).toEqual({
			allowed: true,
			reason: null,
			until: '2026-12-28T09:10:00.000Z',
			runId: null
		});
		expect(undoAfter(600, { effect: effect() })).toMatchObject({ allowed: false, reason: 'window' });
	});

	it('is closed once the run the answer started has begun, and names it', () => {
		const started = effect({ restart: 'resumed', runId: RUN });
		expect(undoAfter(5, { effect: started })).toMatchObject({ allowed: true });
		expect(undoAfter(5, { effect: started, runBegan: true })).toMatchObject({
			allowed: false,
			reason: 'acted',
			runId: RUN
		});
	});

	it('is closed at once for an answer a live run read, or that set something off', () => {
		const injected = effect({ restart: 'injected', runId: RUN });
		expect(undoAfter(5, { effect: injected })).toMatchObject({ reason: 'acted', runId: RUN });
		expect(undoAfter(5, { effect: effect({ final: true }) })).toMatchObject({ reason: 'acted', runId: null });
	});

	it('does not blame a begun run for an answer that started none', () => {
		expect(undoAfter(5, { effect: effect({ restart: 'failed' }), runBegan: true })).toMatchObject({
			allowed: true
		});
	});

	it('says nothing about an item nobody answered, or that was closed for its owner', () => {
		expect(inboxAnswerUndo({ answeredAt: null, effect: effect(), runBegan: false })).toBeNull();
		expect(undoAfter(5, { effect: effect({ closedBy: 'system' }) })).toBeNull();
		expect(undoAfter(5, { effect: null })).toBeNull();
	});

	it('calls an old answer too late even when what it did was never recorded', () => {
		expect(undoAfter(3600, { effect: null })).toMatchObject({ allowed: false, reason: 'window' });
	});
});

describe('inboxAnswerStartedRunId', () => {
	it('is the run a resume started, never the live run an answer went into', () => {
		expect(inboxAnswerStartedRunId(effect({ restart: 'queued', runId: RUN }))).toBe(RUN);
		expect(inboxAnswerStartedRunId(effect({ restart: 'injected', runId: RUN }))).toBeNull();
		expect(inboxAnswerStartedRunId(null)).toBeNull();
	});
});
