import type {
    SkillReadinessDetail,
    SkillRequirement,
    SkillRequirementKind,
    SkillRequirementReason,
} from '@ever-works/contracts';
import type { Skill } from '../entities/skill.entity';

/** What the Agent reads. The names come from a Skill, which may be somebody else's text. */
const NAME_MAX_CHARS = 200;

/** A longer title is refused when the Task is created. */
const TASK_TITLE_MAX_CHARS = 200;

const KIND_NAMES: Record<SkillRequirementKind, string> = {
    tool: 'Tool',
    credential: 'Credential',
    connection: 'Connection',
    pluginSetting: 'Plugin setting',
};

const REASONS: Record<SkillRequirementReason, string> = {
    notSet: 'not set',
    notConnected: 'not connected',
    disabled: 'switched off',
    refusedByGrants: 'refused by the access rules',
    pluginNotEnabled: 'its plugin is not enabled',
    settingMissing: 'a setting is missing',
    checkFailed: 'could not be checked',
};

export function skillRepairTaskTitle(skill: Pick<Skill, 'title'>): string {
    const title = `Fix requirements for Skill: ${oneLine(skill.title)}`;
    return title.slice(0, TASK_TITLE_MAX_CHARS);
}

/** Names every requirement that is not met, by its own identifier and never with a value. */
export function skillRepairTaskDescription(
    skill: Pick<Skill, 'id' | 'title' | 'readinessDetail'>,
): string {
    const problems = problemLines(skill.readinessDetail ?? null);
    return [
        `No run can use the Skill "${oneLine(skill.title)}" the way it is. Find out what each point below needs and fix it.`,
        '',
        'What is missing:',
        ...problems.map((problem) => `- ${problem}`),
        '',
        `Skill id: ${skill.id}`,
        '',
        'Some steps only a person can do, such as entering a key or signing in to a service. Ask for those here and name them exactly. Never write a key or a password into this Task.',
        'When everything is in place, close this Task. The Skill is checked again within two hours, or at once with "Re-check" on its page.',
    ].join('\n');
}

function problemLines(detail: SkillReadinessDetail | null): string[] {
    const lines = [...reachLines(detail), ...requirementLines(detail)];
    if (lines.length > 0) return lines;
    return ['It could not be checked whether the Skill is ready. Look at what it needs first.'];
}

function reachLines(detail: SkillReadinessDetail | null): string[] {
    if (!detail) return [];
    if (detail.boundTargetCount === 0) {
        return ['It is not attached to any Agent, Work or workspace.'];
    }
    if (detail.mutedBindingCount >= detail.boundTargetCount) {
        return ['Everything it is attached to is switched off for the runs of Agents.'];
    }
    return [];
}

function requirementLines(detail: SkillReadinessDetail | null): string[] {
    const shown = detail?.requirements ?? [];
    const unmet = shown.filter((row) => row.status !== 'met');
    const lines = unmet.map(requirementLine);
    const hiddenCount = detail?.truncatedCount ?? 0;
    // The rows that are met come last: once one of them is shown, nothing that is missing was cut.
    const isEveryShownRowUnmet = unmet.length === shown.length;
    if (hiddenCount > 0 && isEveryShownRowUnmet) {
        lines.push(`More than fits here. The page of the Skill counts ${hiddenCount} more.`);
    }
    return lines;
}

function requirementLine(row: SkillRequirement): string {
    const name = `${KIND_NAMES[row.kind]}: \`${oneLine(row.id).replaceAll('`', '')}\``;
    if (!row.reason) return name;
    return `${name} (${REASONS[row.reason]})`;
}

function oneLine(text: string): string {
    return text.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX_CHARS);
}
