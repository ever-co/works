import type { SkillCardState } from './readiness.js';

/**
 * Skills shelf: repairing a Skill that no run can use.
 *
 * Shared by the server that carries a repair out and the page that offers it.
 */

/** What `POST /api/skills/:id/repair` can do. `delegate` hands the repair to an Agent as a Task. */
export const SKILL_REPAIR_ACTIONS = ['attach', 'unmute', 'enable', 'recheck', 'delegate'] as const;

export type SkillRepairAction = (typeof SKILL_REPAIR_ACTIONS)[number];

/** A Task that carries this label followed by a Skill's id is the repair of that Skill. */
export const SKILL_REPAIR_LABEL_PREFIX = 'skill-repair:';

export function skillRepairLabel(skillId: string): string {
	return `${SKILL_REPAIR_LABEL_PREFIX}${skillId}`;
}

/** The states an Agent can be asked to repair. The other ones are a person's own choice, or fine. */
export const SKILL_CARD_STATES_DELEGABLE = [
	'needs_setup',
	'missing_requirements',
	'blocked_by_access',
	'unknown',
	'check_failed'
] as const satisfies readonly SkillCardState[];

export function canDelegateSkillRepair(state: SkillCardState): boolean {
	return (SKILL_CARD_STATES_DELEGABLE as readonly string[]).includes(state);
}

/** The unfinished repair Task of a Skill. There is at most one. */
export interface SkillOpenRepair {
	taskId: string;
	/** What people call the Task, such as `T-42`. */
	taskSlug: string;
	/** `null` when the Agent is gone. */
	agentId: string | null;
	agentName: string | null;
	/** ISO timestamp. */
	openedAt: string;
	/** The user who asked for the repair. */
	openedById: string;
}

/**
 * How the run of a repair Task began. `queued` waits for a free slot or for a
 * paused Agent, `starting` was still being handed over when the answer left,
 * `failed` leaves the Task open without a run.
 */
export const SKILL_REPAIR_RUN_STATES = ['started', 'queued', 'starting', 'failed'] as const;

export type SkillRepairRunState = (typeof SKILL_REPAIR_RUN_STATES)[number];
