import type { SkillCapturePayload } from './skill-capture.types';

/**
 * Producer-side seam for drafting a Skill from a finished run (AW-08).
 *
 * ## Returning `null`
 *
 * `null` (and a rejection) means nothing was enqueued: no job runtime is
 * configured, or it could not be reached. Nothing else would ever write the
 * placeholder row, so the caller drafts in its own process instead. A dropped
 * capture never leaves a person waiting for a draft nobody writes.
 *
 * Enqueueing twice for one Skill is harmless: the consumer claims the
 * placeholder before it asks the model for anything.
 */
export interface SkillCaptureDispatcher {
    dispatchSkillCapture(payload: SkillCapturePayload): Promise<string | null>;
}

export const SKILL_CAPTURE_DISPATCHER = Symbol('SKILL_CAPTURE_DISPATCHER');
