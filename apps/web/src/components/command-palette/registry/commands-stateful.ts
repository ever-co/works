import { CalendarSync, CirclePause, CirclePlay, Zap, type LucideIcon } from 'lucide-react';
import type { AgentStatus } from '@/lib/api/agents.shared';
import type { MissionStatus } from '@/lib/api/missions';
import type { PaletteTarget, PaletteTargetKind } from '@/lib/palette/command-targets';
import type { PaletteStatefulCommand, PaletteStatefulCommandId, PaletteTranslator } from './types';

const TEXTS = 'dashboard.commandPalette.stateful';

/** Keys of `dashboard.commandPalette.stateful.reasons`. */
type BlockKey =
    | 'ownerOnly'
    | 'editorOnly'
    | 'alreadyPaused'
    | 'notPaused'
    | 'notActivated'
    | 'alreadyRunning'
    | 'resumeFirst'
    | 'notActive'
    | 'completed'
    | 'noSchedule'
    | 'schedulePaused'
    | 'workPaused';

type BlockRule = (target: PaletteTarget) => BlockKey | null;

/** What the API refuses for each status of an Agent; a status that is not listed goes through. */
const PAUSE_AGENT_BLOCKS: Partial<Record<AgentStatus, BlockKey>> = {
    paused: 'alreadyPaused',
    draft: 'notActivated',
    archived: 'notActive',
};
const RESUME_AGENT_BLOCKS: Partial<Record<AgentStatus, BlockKey>> = {
    active: 'notPaused',
    running: 'notPaused',
    draft: 'notActivated',
    archived: 'notActive',
};
const RUN_AGENT_BLOCKS: Partial<Record<AgentStatus, BlockKey>> = {
    paused: 'resumeFirst',
    running: 'alreadyRunning',
    draft: 'notActivated',
    archived: 'notActive',
};

const PAUSE_MISSION_BLOCKS: Partial<Record<MissionStatus, BlockKey>> = {
    paused: 'alreadyPaused',
    completed: 'completed',
    failed: 'notActive',
};
/** A failed Mission can be resumed: that is how it is started again. */
const RESUME_MISSION_BLOCKS: Partial<Record<MissionStatus, BlockKey>> = {
    active: 'notPaused',
    completed: 'completed',
};

function ownedAndInStatus(blocks: Partial<Record<string, BlockKey>>): BlockRule {
    return (target) => {
        if (!target.canChange) return 'ownerOnly';
        return blocks[target.status ?? ''] ?? null;
    };
}

const workScheduleBlock: BlockRule = (target) => {
    if (!target.canChange) return 'editorOnly';
    if (target.isWorkPaused) return 'workPaused';
    if (target.status === 'active') return null;
    if (target.status === 'paused') return 'schedulePaused';
    return 'noSchedule';
};

/** A Task of any status can run, as on its own page. */
const taskBlock: BlockRule = (target) => {
    if (!target.canChange) return 'ownerOnly';
    return null;
};

interface StatefulCommandParts {
    id: PaletteStatefulCommandId;
    icon: LucideIcon;
    targetKind: PaletteTargetKind;
    /** Keys of `stateful.titles`, `stateful.actions` and `stateful.done`. */
    titleKey: 'pause' | 'resume' | 'run' | 'runSchedule';
    actionKey: 'pause' | 'resume' | 'run';
    block: BlockRule;
}

function statefulCommand(parts: StatefulCommandParts): PaletteStatefulCommand {
    const { id, icon, targetKind, titleKey, actionKey, block } = parts;
    const name = (t: PaletteTranslator) => t(`${TEXTS}.commands.${id}`);
    const command: PaletteStatefulCommand = {
        id,
        icon,
        name,
        targetKind,
        // The dots say that a question follows.
        label: ({ t }) => `${name(t)}…`,
        aliases: ({ t }) => t(`${TEXTS}.aliases.${id}`),
        available: (ctx) => ctx.chooseTarget !== undefined,
        blockedReason: ({ t, isOffline }) => {
            if (!isOffline) return null;
            return t(`${TEXTS}.reasons.offline`);
        },
        keepsPaletteOpen: true,
        run: (ctx) => ctx.chooseTarget?.(command),
        targetQuestion: (t) => t(`${TEXTS}.questions.${targetKind}`),
        targetBlockedReason: (t, target) => {
            const key = block(target);
            if (!key) return null;
            return t(`${TEXTS}.reasons.${key}`);
        },
        confirmation: (t, { name }) => ({
            title: t(`${TEXTS}.titles.${titleKey}`, { name }),
            body: t(`${TEXTS}.effects.${id}`),
            action: t(`${TEXTS}.actions.${actionKey}`),
        }),
        doneNotice: (t, { name }) => t(`${TEXTS}.done.${titleKey}`, { name }),
    };
    return command;
}

/** The commands that change data (AW-01 spec FR-23), each through a route that exists. */
export const STATEFUL_COMMANDS: readonly PaletteStatefulCommand[] = [
    statefulCommand({
        id: 'pauseAgent',
        icon: CirclePause,
        targetKind: 'agent',
        titleKey: 'pause',
        actionKey: 'pause',
        block: ownedAndInStatus(PAUSE_AGENT_BLOCKS),
    }),
    statefulCommand({
        id: 'resumeAgent',
        icon: CirclePlay,
        targetKind: 'agent',
        titleKey: 'resume',
        actionKey: 'resume',
        block: ownedAndInStatus(RESUME_AGENT_BLOCKS),
    }),
    statefulCommand({
        id: 'runAgent',
        icon: Zap,
        targetKind: 'agent',
        titleKey: 'run',
        actionKey: 'run',
        block: ownedAndInStatus(RUN_AGENT_BLOCKS),
    }),
    statefulCommand({
        id: 'pauseMission',
        icon: CirclePause,
        targetKind: 'mission',
        titleKey: 'pause',
        actionKey: 'pause',
        block: ownedAndInStatus(PAUSE_MISSION_BLOCKS),
    }),
    statefulCommand({
        id: 'resumeMission',
        icon: CirclePlay,
        targetKind: 'mission',
        titleKey: 'resume',
        actionKey: 'resume',
        block: ownedAndInStatus(RESUME_MISSION_BLOCKS),
    }),
    statefulCommand({
        id: 'runWorkSchedule',
        icon: CalendarSync,
        targetKind: 'work',
        titleKey: 'runSchedule',
        actionKey: 'run',
        block: workScheduleBlock,
    }),
    statefulCommand({
        id: 'runTask',
        icon: Zap,
        targetKind: 'task',
        titleKey: 'run',
        actionKey: 'run',
        block: taskBlock,
    }),
];
