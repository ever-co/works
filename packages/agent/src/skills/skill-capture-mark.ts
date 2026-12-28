import { randomBytes } from 'node:crypto';
import { SKILL_CAPTURE_BUDGET_MS } from '@ever-works/contracts';

/**
 * Skills shelf: what `skills.contentHash` holds while a Skill of a run has no
 * text yet. Every written Skill keeps a hex digest there, so a mark is never
 * taken for one, and any write to the text replaces it: a draft can only fill
 * the row while the mark it read is still there.
 */
const MARK_RE = /^draft:(waiting|writing):(\d+):[0-9a-f]+$/;

/** Longest a draft waits for a worker to pick it up. */
const WAITING_MAX_MS = 5 * 60_000;
/** A draft that is written ends within its budget; a little room for the last write. */
const WRITING_MAX_MS = SKILL_CAPTURE_BUDGET_MS + 30_000;

type DraftPhase = 'waiting' | 'writing';

export function newDraftMark(phase: DraftPhase, now: number = Date.now()): string {
    return `draft:${phase}:${now}:${randomBytes(4).toString('hex')}`;
}

/** The Skill was asked for and has no text yet. */
export function isUnwrittenDraft(skill: { contentHash: string }): boolean {
    return MARK_RE.test(skill.contentHash);
}

/** Nobody is writing this draft any more: its process went away, or no worker took it. */
export function isStrandedDraft(skill: { contentHash: string }, now: number = Date.now()): boolean {
    const mark = MARK_RE.exec(skill.contentHash);
    if (!mark) return false;
    const age = now - Number(mark[2]);
    if (mark[1] === 'waiting') return age > WAITING_MAX_MS;
    return age > WRITING_MAX_MS;
}

/** Whether a process may start writing this draft. */
export function isDraftFree(skill: { contentHash: string }, now: number = Date.now()): boolean {
    const mark = MARK_RE.exec(skill.contentHash);
    if (!mark) return false;
    if (mark[1] === 'waiting') return true;
    return isStrandedDraft(skill, now);
}
