/**
 * Skills shelf: a Skill drafted from a finished run.
 *
 * Shared by the server that drafts it, the job that drives the drafting and
 * the run page that waits for it.
 */

/** Where the Skill of a run stands. */
export const SKILL_CAPTURE_STATES = ['none', 'drafting', 'needs_review', 'accepted'] as const;

export type SkillCaptureState = (typeof SKILL_CAPTURE_STATES)[number];

/**
 * How the last attempt to draft a Skill from a run ended. Every outcome except
 * `drafted` leaves no Skill behind.
 */
export const SKILL_CAPTURE_OUTCOMES = ['drafted', 'nothing_usable', 'rejected', 'failed'] as const;

export type SkillCaptureOutcome = (typeof SKILL_CAPTURE_OUTCOMES)[number];

/** The answer of `GET /api/skills/from-run/:runId`. */
export interface SkillCaptureStatus {
	runId: string;
	state: SkillCaptureState;
	/** The Skill of this run, or `null` when there is none. */
	skillId: string | null;
	title: string | null;
	/** How the last attempt ended, or `null` when this run was never tried. */
	lastOutcome: SkillCaptureOutcome | null;
}

/** Longest title a person can give the draft: the width of the Skill's title column. */
export const SKILL_CAPTURE_TITLE_MAX_CHARS = 120;
/** Longest note telling the drafting agent what to stress. */
export const SKILL_CAPTURE_EMPHASIS_MAX_CHARS = 280;
export const SKILL_CAPTURE_TAGS_MAX = 6;
/** How many lines of a run's timeline the draft is written from. */
export const SKILL_CAPTURE_RUN_LINES_MAX = 500;
/** `agent_run_logs.step` of the line that records how a drafting ended. */
export const SKILL_CAPTURE_RUN_STEP = 'skill-capture';

export function isSkillCaptureOutcome(value: unknown): value is SkillCaptureOutcome {
	return typeof value === 'string' && (SKILL_CAPTURE_OUTCOMES as readonly string[]).includes(value);
}
