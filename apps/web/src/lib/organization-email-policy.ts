import type {
    AgentInboxDto,
    AgentInboxMode,
    EmailSendCapField,
    EmailSendCapsOverride,
    EmailSendPolicyOverride,
} from '@ever-works/contracts';
import {
    formatCapInput,
    parseCapInput,
    type EmailApprovalChoice,
    type MailSentAlone,
} from './agent-email-policy';

/** What `GET /api/email/organization/send-policy` answers. */
export interface OrganizationSendPolicyView {
    organizationId: string;
    /** `null` when the organization sets nothing of its own. */
    policy: EmailSendPolicyOverride | null;
    platform: {
        /** `false` when the deployment has every send limit turned off. */
        enforced: boolean;
        defaultMode: AgentInboxMode;
        /** Only the limits the platform really applies. A missing one is no limit. */
        configuredCaps: Partial<Record<EmailSendCapField, number>>;
    };
    /** Missing from an API that does not say it yet: the save is then the check. */
    canManage?: boolean;
}

/** Limits that count per Agent, in the order of the page. */
export const ORGANIZATION_AGENT_CAP_FIELDS = [
    'inboxDailySends',
    'inboxBurstSends',
    'inboxBurstRecipients',
    'recipientsPerMessage',
] as const satisfies readonly EmailSendCapField[];

/** Limits that count everything one account sends. */
export const ORGANIZATION_ACCOUNT_CAP_FIELDS = [
    'workspaceDailySends',
    'workspaceMonthlySends',
] as const satisfies readonly EmailSendCapField[];

const CAP_FIELDS: readonly EmailSendCapField[] = [
    ...ORGANIZATION_AGENT_CAP_FIELDS,
    ...ORGANIZATION_ACCOUNT_CAP_FIELDS,
];

/** What the fields of the form hold. */
export interface OrganizationSendPolicyDraft {
    mode: EmailApprovalChoice;
    caps: Record<EmailSendCapField, string>;
}

export function sendPolicyDraft(
    policy: EmailSendPolicyOverride | null,
): OrganizationSendPolicyDraft {
    const caps = {} as Record<EmailSendCapField, string>;
    for (const field of CAP_FIELDS) {
        caps[field] = formatCapInput(policy?.caps?.[field]);
    }
    return { mode: policy?.defaultMode ?? 'inherit', caps };
}

/**
 * What leaves without a person when the platform decides. Its Auto-send still holds mail to somebody
 * an Agent has never written to, unless the deployment lifted that, which the page is not told.
 */
export function mailSentAloneByPlatform(defaultMode: AgentInboxMode): MailSentAlone {
    if (defaultMode === 'draft-review') return 'nothing';
    return 'to-known-people';
}

export function hasInvalidLimit(draft: OrganizationSendPolicyDraft): boolean {
    return CAP_FIELDS.some((field) => parseCapInput(draft.caps[field]) === undefined);
}

function changedCaps(
    policy: EmailSendPolicyOverride | null,
    draft: OrganizationSendPolicyDraft,
): EmailSendCapsOverride {
    const changes: EmailSendCapsOverride = {};
    for (const field of CAP_FIELDS) {
        const typed = parseCapInput(draft.caps[field]);
        const stored = policy?.caps?.[field] ?? null;
        const isChanged = typed !== undefined && typed !== stored;
        if (isChanged) changes[field] = typed;
    }
    return changes;
}

/** Only what the person changed, so a rule another admin saved meanwhile stays. */
export function sendPolicyChanges(
    policy: EmailSendPolicyOverride | null,
    draft: OrganizationSendPolicyDraft,
): EmailSendPolicyOverride {
    const changes: EmailSendPolicyOverride = {};
    const mode = draft.mode === 'inherit' ? null : draft.mode;
    if (mode !== (policy?.defaultMode ?? null)) changes.defaultMode = mode;
    const caps = changedCaps(policy, draft);
    if (Object.keys(caps).length > 0) changes.caps = caps;
    return changes;
}

/** One of the person's Agents, and how far it follows the rules of the organization. */
export interface OrganizationAgentMailRow {
    id: string;
    name: string;
    /** The Agent's own way of sending, or `null` when the organization decides. */
    ownMode: AgentInboxMode | null;
    hasOwnLimits: boolean;
}

export function agentMailRows(
    agents: readonly { id: string; name: string }[],
    inboxes: readonly Pick<AgentInboxDto, 'agentId' | 'mode' | 'caps'>[],
): OrganizationAgentMailRow[] {
    const inboxByAgent = new Map(inboxes.map((inbox) => [inbox.agentId, inbox]));
    return agents.map(({ id, name }) => {
        const inbox = inboxByAgent.get(id);
        const ownCaps = Object.values(inbox?.caps ?? {});
        return {
            id,
            name,
            ownMode: inbox?.mode ?? null,
            hasOwnLimits: ownCaps.some((cap) => typeof cap === 'number'),
        };
    });
}
