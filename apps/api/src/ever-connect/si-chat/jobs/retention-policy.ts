import { type ChatMember, identifier } from '../result-policy';

type Organization = Pick<ChatMember, 'tenantId' | 'organizationId'>;

interface ConversationActivity extends Organization {
    lastMessageAt: number | null;
    /** Maximum stored message creation time for this conversation, in epoch milliseconds. */
    latestMessageAt: number | null;
}

export interface RetentionCheck {
    readonly operatorDays?: number;
    /** A missing settings row is unresolved. Only an explicit null retentionDays inherits. */
    readonly settings?: (Organization & { retentionDays: number | null }) | null;
    /** A missing conversation row never establishes eligibility. */
    readonly conversation?: ConversationActivity | null;
    /** Server clock around the snapshot read, in epoch milliseconds. */
    readonly startedAt: number;
    readonly finishedAt: number;
}

const dayMs = 86_400_000;
// The deployment policy defaults to 365 elapsed days when the operator omits the setting.
const defaultOperatorDays = 365;
// JavaScript Date spans 100 million days on either side of the epoch.
// A safe integer timestamp can exceed that range, including after adding retention.
const maxDateMs = 100_000_000 * dayMs;

function validDays(days: number) {
    return Number.isInteger(days) && days >= 1 && days <= 730;
}

function validTime(time: number | null): time is number {
    return typeof time === 'number' && Number.isSafeInteger(time) && time >= 0 && time <= maxDateMs;
}

function sameOrganization(conversation: Organization, settings: Organization) {
    if (!identifier(conversation.tenantId) || !identifier(conversation.organizationId)) {
        return false;
    }
    return (
        settings.tenantId === conversation.tenantId &&
        settings.organizationId === conversation.organizationId
    );
}

function retentionDays(
    conversation: Organization,
    settings: RetentionCheck['settings'],
    operatorDays = defaultOperatorDays,
) {
    if (!settings) return undefined;
    if (!sameOrganization(conversation, settings)) return undefined;
    if (!validDays(operatorDays)) return undefined;
    const days = settings.retentionDays;
    if (days === null) return operatorDays;
    if (!validDays(days) || days >= operatorDays) return undefined;
    return days;
}

function latestActivity({ latestMessageAt, lastMessageAt }: ConversationActivity) {
    if (!validTime(latestMessageAt)) return undefined;
    if (lastMessageAt === null) return latestMessageAt;
    if (!validTime(lastMessageAt)) return undefined;
    // Batch inserts may run ahead of the conversation timestamp. A later
    // conversation touch can only postpone eligibility, never bring it forward.
    return Math.max(lastMessageAt, latestMessageAt);
}

function validReadWindow(start: number, finish: number) {
    return validTime(start) && validTime(finish) && start <= finish;
}

/**
 * For an independently identified SI conversation and its authoritative settings.
 * A due result is advisory. Recheck scope, policy and the latest message in the
 * same transaction as any future removal. Never infer activity from updatedAt.
 */
export function conversationRetention(check: RetentionCheck): 'undetermined' | 'retain' | 'due' {
    const { conversation, startedAt, finishedAt } = check;
    if (!conversation) return 'undetermined';
    if (!validReadWindow(startedAt, finishedAt)) return 'undetermined';
    const days = retentionDays(conversation, check.settings, check.operatorDays);
    if (days === undefined) return 'undetermined';
    const last = latestActivity(conversation);
    if (last === undefined || last > finishedAt) return 'undetermined';
    const deadline = last + days * dayMs;
    if (!validTime(deadline)) return 'undetermined';
    return deadline <= startedAt ? 'due' : 'retain';
}
