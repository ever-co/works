import { type ChatMember, identifier } from '../result-policy';

type Organization = Pick<ChatMember, 'tenantId' | 'organizationId'>;

export interface RetentionCheck {
    readonly operatorDays?: number;
    readonly settings: Organization & { retentionDays: number | null };
    readonly conversation: Organization & {
        lastMessageAt: number | null;
        /** Maximum stored message creation time for this conversation, in epoch milliseconds. */
        latestMessageAt: number | null;
    };
    /** Server clock around the snapshot read, in epoch milliseconds. */
    readonly startedAt: number;
    readonly finishedAt: number;
}

const dayMs = 86_400_000;

function validDays(days: number) {
    return Number.isInteger(days) && days >= 1 && days <= 730;
}

function validTime(time: number | null): time is number {
    return (
        time !== null &&
        Number.isSafeInteger(time) &&
        time >= 0 &&
        Number.isFinite(new Date(time).getTime())
    );
}

function retentionDays({ conversation, settings, operatorDays = 365 }: RetentionCheck) {
    if (
        !identifier(conversation?.tenantId) ||
        !identifier(conversation?.organizationId) ||
        settings?.tenantId !== conversation.tenantId ||
        settings.organizationId !== conversation.organizationId ||
        !validDays(operatorDays)
    )
        return undefined;
    const days = settings.retentionDays;
    if (days === null) return operatorDays;
    return validDays(days) && days < operatorDays ? days : undefined;
}

/**
 * For an independently identified SI conversation and its authoritative settings.
 * A due result is advisory. Recheck scope, policy and the latest message in the
 * same transaction as any future removal. Never infer activity from updatedAt.
 */
export function conversationRetention(check: RetentionCheck): 'undetermined' | 'retain' | 'due' {
    const days = retentionDays(check);
    if (days === undefined) return 'undetermined';

    const { startedAt, finishedAt } = check;
    const { lastMessageAt, latestMessageAt } = check.conversation;
    if (
        !validTime(startedAt) ||
        !validTime(finishedAt) ||
        finishedAt < startedAt ||
        !validTime(latestMessageAt) ||
        (lastMessageAt !== null && !validTime(lastMessageAt))
    )
        return 'undetermined';

    // Batch inserts may run ahead of the conversation timestamp. A later
    // conversation touch can only postpone eligibility, never bring it forward.
    const last = Math.max(lastMessageAt ?? latestMessageAt, latestMessageAt);
    const deadline = last + days * dayMs;
    if (last > finishedAt || !validTime(deadline)) return 'undetermined';
    return deadline <= startedAt ? 'due' : 'retain';
}
