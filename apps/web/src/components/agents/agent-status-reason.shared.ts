import type { AgentStatusDotTone, AgentStatusDto } from '@ever-works/contracts';
import { ROUTES } from '@/lib/constants';

/** The `dashboard.agentsPage.status` headline of each reason. */
const HEADLINE_KEY = {
    working: 'working',
    idle: 'idle',
    waitingOnYou: 'waitingOnYou',
    pausedByYou: 'pausedByYou',
    blockedOnCredential: 'blockedOnCredential',
    stoppedByFailures: 'stoppedByFailures',
    stoppedAtACap: 'stoppedAtACap',
    stoppedByThePlatform: 'stoppedByThePlatform',
    blockedOnSchedule: 'blockedOnSchedule',
    notStarted: 'notStarted',
    archived: 'archived',
} as const satisfies Record<AgentStatusDto['reason'], string>;

/** An Agent that came back from the archive is paused, but nobody pressed Pause. */
export function agentStatusHeadlineKey(status: AgentStatusDto) {
    const isPauseWithoutAuthor = status.reason === 'pausedByYou' && !status.since;
    if (isPauseWithoutAuthor) return 'paused' as const;
    return HEADLINE_KEY[status.reason];
}

export const AGENT_STATUS_DOT_CLASS: Record<AgentStatusDotTone, string> = {
    green: 'bg-success',
    amber: 'bg-warning',
    red: 'bg-danger',
    grey: 'bg-text-muted dark:bg-text-muted-dark',
    greyOutline: 'border border-text-muted dark:border-text-muted-dark',
};

export interface AgentStatusLink {
    labelKey:
        | 'openTheRun'
        | 'seeTheRun'
        | 'seeTheFailingRun'
        | 'openTheDecisions'
        | 'fixTheConnection'
        | 'openTheBudget'
        | 'changeTheSchedule';
    href: string;
}

const RUN_LINK_LABEL: Partial<Record<AgentStatusDto['reason'], AgentStatusLink['labelKey']>> = {
    working: 'openTheRun',
    stoppedByFailures: 'seeTheFailingRun',
};

function runLinkOf(status: AgentStatusDto): AgentStatusLink[] {
    if (status.linkKind !== 'run' || !status.linkId) return [];
    const labelKey = RUN_LINK_LABEL[status.reason] ?? 'seeTheRun';
    return [{ labelKey, href: ROUTES.DASHBOARD_AGENT_SESSION(status.linkId) }];
}

function solvingLinkOf(status: AgentStatusDto): AgentStatusLink[] {
    switch (status.reason) {
        case 'waitingOnYou':
            return [
                {
                    labelKey: 'openTheDecisions',
                    href: `${ROUTES.DASHBOARD_INBOX}?view=decisions&agentId=${status.agentId}`,
                },
            ];
        case 'blockedOnCredential':
            return [
                {
                    labelKey: 'fixTheConnection',
                    href: ROUTES.DASHBOARD_SETTINGS_PLUGIN_CATEGORY('ai-provider'),
                },
            ];
        case 'stoppedAtACap':
            return [
                {
                    labelKey: 'openTheBudget',
                    href: ROUTES.DASHBOARD_AGENT_BUDGETS(status.agentId),
                },
            ];
        case 'blockedOnSchedule':
            return [
                {
                    labelKey: 'changeTheSchedule',
                    href: ROUTES.DASHBOARD_AGENT_SETTINGS(status.agentId),
                },
            ];
        default:
            return [];
    }
}

/** Where a person goes from here: the run that shows it, then the page that solves it. */
export function agentStatusLinks(status: AgentStatusDto): AgentStatusLink[] {
    return [...runLinkOf(status), ...solvingLinkOf(status)];
}

const STOPPED: ReadonlySet<AgentStatusDto['reason']> = new Set([
    'pausedByYou',
    'blockedOnCredential',
    'stoppedByFailures',
    'stoppedAtACap',
    'stoppedByThePlatform',
    'blockedOnSchedule',
]);

export function isAgentStopped(status: AgentStatusDto): boolean {
    return STOPPED.has(status.reason);
}
