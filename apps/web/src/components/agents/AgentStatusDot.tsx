'use client';

import { useTranslations } from 'next-intl';
import { AGENT_STATUS_DOT, type AgentStatusDto } from '@ever-works/contracts';
import { useRelativeTimeText } from '@/components/ui/show-datetime';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils/cn';
import {
    AGENT_STATUS_DOT_CLASS,
    agentStatusHeadlineKey,
    agentStatusLinks,
    isRefusedAiKey,
} from './agent-status-reason.shared';

interface Props {
    status: AgentStatusDto;
    /** For a list: the dot and its headline, without the sentence and the links. */
    compact?: boolean;
    /** A draft that never ran reads "Draft": it waits to be started. */
    isDraft?: boolean;
}

/**
 * The one way an Agent's live status is drawn: a dot, and always the words
 * beside it. The reason comes from the API and is never worked out here.
 */
export function AgentStatusDot({ status, compact = false, isDraft = false }: Props) {
    const t = useTranslations('dashboard.agentsPage.status');
    const isWorking = status.reason === 'working';

    return (
        <div className="min-w-0" data-testid="agent-status-dot" data-reason={status.reason}>
            {/* Only the headline is announced: the sentence below carries a time that keeps counting. */}
            <p
                role={compact ? undefined : 'status'}
                className={cn(
                    'flex min-w-0 items-center text-text dark:text-text-dark',
                    compact ? 'gap-1.5 text-[11px]' : 'gap-2 text-sm font-medium',
                )}
            >
                <span
                    aria-hidden
                    className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        AGENT_STATUS_DOT_CLASS[AGENT_STATUS_DOT[status.reason]],
                        isWorking && 'animate-pulse motion-reduce:animate-none',
                    )}
                />
                <span className={cn(compact && 'truncate')}>
                    {t(agentStatusHeadlineKey(status, isDraft))}
                </span>
            </p>
            {compact ? null : <AgentStatusExplanation status={status} />}
        </div>
    );
}

function AgentStatusExplanation({ status }: { status: AgentStatusDto }) {
    const t = useTranslations('dashboard.agentsPage.status');
    const sentence = useAgentStatusSentence(status);
    const links = agentStatusLinks(status);
    const repeatCount = status.repeatCount ?? 0;
    // Pausing an Agent twice is a choice; being stopped twice is a loop.
    const isLoop = repeatCount > 1 && status.reason !== 'pausedByYou';

    return (
        <div className="mt-1 space-y-1 text-xs text-text-secondary dark:text-text-secondary-dark">
            <p>{sentence}</p>
            {status.note ? (
                <div className="border-s-2 border-border dark:border-border-dark ps-2">
                    <p
                        dir="auto"
                        className="whitespace-pre-wrap break-words text-text dark:text-text-dark"
                        data-testid="agent-pause-note"
                    >
                        {status.note}
                    </p>
                </div>
            ) : null}
            {isLoop ? <p>{t('repeated', { count: repeatCount })}</p> : null}
            {links.length > 0 ? (
                <p className="flex flex-wrap gap-x-3 gap-y-1">
                    {links.map((link) => (
                        <Link
                            key={link.labelKey}
                            href={link.href}
                            className="font-medium text-primary hover:underline"
                        >
                            {t(link.labelKey)}
                        </Link>
                    ))}
                </p>
            ) : null}
        </div>
    );
}

/** A scheduled time that has just passed: the scheduler picks it up within minutes. */
function isPast(value: string | null | undefined): boolean {
    return Boolean(value) && new Date(value as string).getTime() <= Date.now();
}

/** Why the Agent is in this state, in one sentence. */
function useAgentStatusSentence(status: AgentStatusDto): string {
    const t = useTranslations('dashboard.agentsPage.status');
    const relativeTimeText = useRelativeTimeText();
    const since = status.since ? relativeTimeText(status.since) : '';

    switch (status.reason) {
        case 'working':
            return since ? t('workingSince', { time: since }) : t('workingNow');
        case 'idle':
            if (!since) return t('idleNoSchedule');
            return isPast(status.since) ? t('idleDue') : t('idleNext', { time: since });
        case 'waitingOnYou':
            return t('waitingOnYouHint', { count: status.openDecisionCount ?? 1 });
        case 'pausedByYou':
            return since ? t('pausedSince', { time: since }) : t('pausedHint');
        case 'blockedOnCredential': {
            const subject = status.subjectLabel;
            if (subject && isRefusedAiKey(status)) return t('aiKeyRefusedHint', { subject });
            return subject ? t('blockedOnCredentialBy', { subject }) : t('blockedOnCredentialHint');
        }
        case 'stoppedByFailures':
            return t('stoppedByFailuresHint', { count: status.failureCount ?? 0 });
        case 'stoppedAtACap':
            if (status.capScope === 'account') return t('stoppedAtTheAccountCapHint');
            return t('stoppedAtACapHint');
        case 'stoppedByThePlatform':
            return t('stoppedByThePlatformHint');
        case 'blockedOnSchedule':
            return t('blockedOnScheduleHint');
        case 'notStarted':
            return t('notStartedHint');
        case 'archived':
            return t('archivedHint');
    }
}
