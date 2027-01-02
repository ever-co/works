import type { AgentStatusDotTone, AgentStatusDto } from '@ever-works/contracts';
import { ROUTES } from '@/lib/constants';

const ACCOUNT_CAP_HREF = `${ROUTES.DASHBOARD_SETTINGS_WORK_AGENT}#account-budgets`;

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

/** An AI account that is refused now, unlike a stored stop, which leads to the run that hit it. */
export function isRefusedAiKey(status: AgentStatusDto): boolean {
    return status.reason === 'blockedOnCredential' && status.linkKind === 'connection';
}

export function agentStatusHeadlineKey(status: AgentStatusDto, isDraft = false) {
    // An Agent that came back from the archive is paused, but nobody pressed Pause.
    const isPauseWithoutAuthor = status.reason === 'pausedByYou' && !status.since;
    if (isPauseWithoutAuthor) return 'paused' as const;
    if (isRefusedAiKey(status)) return 'aiKeyRefused' as const;
    const isUntouchedDraft = isDraft && status.reason === 'notStarted';
    if (isUntouchedDraft) return 'draft' as const;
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
        | 'checkTheKey'
        | 'openTheBudget'
        | 'changeTheCap'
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

function credentialLinkOf(status: AgentStatusDto): AgentStatusLink {
    if (isRefusedAiKey(status)) {
        return { labelKey: 'checkTheKey', href: ROUTES.DASHBOARD_SETTINGS_MODELS };
    }
    return {
        labelKey: 'fixTheConnection',
        href: ROUTES.DASHBOARD_SETTINGS_PLUGIN_CATEGORY('ai-provider'),
    };
}

function capLinkOf(status: AgentStatusDto): AgentStatusLink {
    if (status.capScope === 'account') return { labelKey: 'changeTheCap', href: ACCOUNT_CAP_HREF };
    return { labelKey: 'openTheBudget', href: ROUTES.DASHBOARD_AGENT_BUDGETS(status.agentId) };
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
            return [credentialLinkOf(status)];
        case 'stoppedAtACap':
            return [capLinkOf(status)];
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
