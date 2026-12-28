/**
 * My Decisions — taking back an answer (AW-03 FR-37 to FR-42).
 *
 * The one rule behind the button and the server's refusal: an answer can be
 * withdrawn for {@link INBOX_ANSWER_UNDO_WINDOW_MS}, and only while nothing has
 * acted on it. Both sides read it from here, so the screen never offers what
 * the server would refuse for a reason it could have known.
 */

/** How long an answer can be taken back. */
export const INBOX_ANSWER_UNDO_WINDOW_MS = 10 * 60_000;

/** Why an answer can no longer be taken back: too late, or already acted on. */
export type InboxAnswerUndoRefusal = 'window' | 'acted';

/**
 * What an answer did, recorded with it on the item. Never carries the answer
 * itself. NULL on the item = nobody recorded it (an answer given before this
 * existed, or one still being handed over).
 */
export interface InboxAnswerEffect {
	/** When the hand-over finished (ISO). Tells two answers of one item apart. */
	recordedAt: string;
	/** What happened to the work: the reply's `restart`. */
	restart: 'injected' | 'resumed' | 'queued' | 'failed' | 'none';
	/** The run the answer started, or was sent to. */
	runId?: string | null;
	/** The answer ended the wait of the item's run, which waits again when the answer is taken back. */
	parkedRun?: boolean;
	/** The answer set off something that cannot be called back (an email left, a merge was allowed). */
	final?: boolean;
	/** The item was closed by an Agent or by the platform: there is no answer of the owner to take back. */
	closedBy?: 'agent' | 'system';
}

/** An answer that was taken back. The record of the item keeps every one of them. */
export interface InboxWithdrawnAnswer {
	text: string | null;
	optionId: string | null;
	/** ISO. */
	answeredAt: string | null;
	/** ISO. */
	withdrawnAt: string;
	withdrawnByUserId: string;
}

/** Whether the answer on an item can be taken back right now, and if not, why. */
export interface InboxAnswerUndo {
	allowed: boolean;
	reason: InboxAnswerUndoRefusal | null;
	/** ISO: the end of the window. */
	until: string;
	/** The run that acted on the answer, when that is the reason. */
	runId: string | null;
}

export interface InboxAnswerUndoInput {
	answeredAt: Date | string | null | undefined;
	effect: InboxAnswerEffect | null | undefined;
	/** Whether the run the answer started has begun. Only read inside the window, for an answer that started one. */
	runBegan: boolean;
	now?: Date;
}

/**
 * The undo state of one answered item, or `null` when undo is not a question
 * for it: no answer, an answer of an Agent or of the platform, or one whose
 * effect is not known yet.
 */
export function inboxAnswerUndo(input: InboxAnswerUndoInput): InboxAnswerUndo | null {
	const answeredAt = toTime(input.answeredAt);
	if (answeredAt === null) return null;
	const effect = input.effect ?? null;
	if (effect?.closedBy) return null;

	const closesAt = answeredAt + INBOX_ANSWER_UNDO_WINDOW_MS;
	const until = new Date(closesAt).toISOString();
	const now = (input.now ?? new Date()).getTime();
	if (now >= closesAt) return { allowed: false, reason: 'window', until, runId: null };
	if (!effect) return null;
	if (answerWasActedOn(effect, input.runBegan)) {
		return { allowed: false, reason: 'acted', until, runId: effect.runId ?? null };
	}
	return { allowed: true, reason: null, until, runId: null };
}

/** The run an answer started, whose start decides whether the answer can still be taken back. */
export function inboxAnswerStartedRunId(effect: InboxAnswerEffect | null | undefined): string | null {
	const started = effect?.restart === 'resumed' || effect?.restart === 'queued';
	return started ? (effect?.runId ?? null) : null;
}

function answerWasActedOn(effect: InboxAnswerEffect, runBegan: boolean): boolean {
	if (effect.final === true) return true;
	if (effect.restart === 'injected') return true;
	const started = effect.restart === 'resumed' || effect.restart === 'queued';
	return started && runBegan;
}

function toTime(value: Date | string | null | undefined): number | null {
	if (!value) return null;
	const time = value instanceof Date ? value.getTime() : Date.parse(value);
	return Number.isFinite(time) ? time : null;
}
