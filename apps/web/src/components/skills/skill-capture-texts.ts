import type { SkillCaptureOutcome } from '@ever-works/contracts';

/** Why no Skill came out of a run. A drafted one speaks for itself. */
export const SKILL_CAPTURE_OUTCOME_KEYS = {
    nothing_usable: 'outcomeNothingUsable',
    rejected: 'outcomeRejected',
    failed: 'outcomeFailed',
} as const satisfies Record<Exclude<SkillCaptureOutcome, 'drafted'>, string>;

export function captureOutcomeKey(outcome: SkillCaptureOutcome | null | undefined) {
    if (!outcome || outcome === 'drafted') return null;
    return SKILL_CAPTURE_OUTCOME_KEYS[outcome];
}
