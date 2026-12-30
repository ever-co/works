'use client';

import { AlertTriangle, CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { heldActionChangeKind } from '@ever-works/contracts';
import { useDateTimeText } from '@/components/ui/show-datetime';
import type { AgentActionProposal } from '@/lib/api/agent-approvals';
import { cn } from '@/lib/utils/cn';
import {
    heldActionContent,
    heldActionProblem,
    heldActionState,
    publishes,
    type HeldActionContent,
    type HeldActionState,
} from './held-action.shared';

const BLOCK =
    'max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border/60 dark:border-border-dark/60 bg-surface-secondary dark:bg-white/5 p-3 text-xs text-text dark:text-text-dark';

const STATE_ICONS: Record<HeldActionState, typeof Clock> = {
    waiting: Clock,
    running: Loader2,
    done: CheckCircle2,
    failed: AlertTriangle,
    expired: XCircle,
    switchedOff: XCircle,
    rejected: XCircle,
};

const STATE_CLASSES: Partial<Record<HeldActionState, string>> = {
    done: 'text-success',
    failed: 'text-danger',
};

/** The words of the approve button: what it does, and that it confirms a change when there is one. */
export function useHeldActionApproveLabel(): (proposal: AgentActionProposal) => string {
    const t = useTranslations('dashboard.approvals.held');
    return (proposal) => {
        const content = heldActionContent(proposal);
        const isPublishing = content !== null && publishes(content.tool);
        if (proposal.staleReason) {
            return isPublishing ? t('confirmPublish') : t('confirmSend');
        }
        return isPublishing ? t('approvePublish') : t('approveSend');
    };
}

function StateLine({ proposal }: { proposal: AgentActionProposal }) {
    const t = useTranslations('dashboard.approvals.held');
    const dateTimeText = useDateTimeText();
    const state = heldActionState(proposal);
    const Icon = STATE_ICONS[state];

    const problem = heldActionProblem(proposal);
    const reason = problem ? t(`problem.${problem}`) : (proposal.executionError ?? '');
    const texts: Record<HeldActionState, () => string> = {
        waiting: () => {
            const date = dateTimeText(proposal.expiresAt);
            return proposal.remindedAt ? t('waitingLong', { date }) : t('waiting', { date });
        },
        running: () => t('running'),
        done: () => t('done', { date: dateTimeText(proposal.executedAt) }),
        failed: () => t('failed', { reason }),
        expired: () => t('expired'),
        switchedOff: () => t('switchedOff'),
        rejected: () => t('rejected'),
    };

    return (
        <p
            className={cn('flex items-start gap-1.5 text-xs', STATE_CLASSES[state])}
            data-testid={`held-action-state-${proposal.id}`}
            data-state={state}
            role="status"
        >
            <Icon
                aria-hidden="true"
                className={cn(
                    'w-3.5 h-3.5 shrink-0 mt-0.5',
                    state === 'running' && 'animate-spin motion-reduce:animate-none',
                )}
            />
            <span dir="auto" className="min-w-0 break-words">
                {texts[state]()}
            </span>
        </p>
    );
}

function ChangedNote({ proposal }: { proposal: AgentActionProposal }) {
    const t = useTranslations('dashboard.approvals.held');
    const isWaiting = heldActionState(proposal) === 'waiting';
    if (!proposal.staleReason || !isWaiting) return null;
    const change = heldActionChangeKind(proposal.staleReason);
    return (
        <div
            role="alert"
            className="flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200"
            data-testid={`held-action-changed-${proposal.id}`}
        >
            <AlertTriangle aria-hidden="true" className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <p className="min-w-0">
                <span className="font-medium">{t('changed')}</span>
                {change ? ` ${t(`change.${change}`)}` : ''}
            </p>
        </div>
    );
}

function Content({ content }: { content: HeldActionContent }) {
    const t = useTranslations('dashboard.approvals.held');
    return (
        <>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
                {content.lines.map(({ key, value }) => (
                    <div key={key} className="contents">
                        <dt className="text-text-secondary dark:text-text-secondary-dark">
                            {t(`line.${key}`)}
                        </dt>
                        <dd dir="auto" className="break-words text-text dark:text-text-dark">
                            {value}
                        </dd>
                    </div>
                ))}
            </dl>
            {/* Everything below was written by a model: shown as text, never as markup. */}
            {content.body !== null && (
                <pre dir="auto" className={cn(BLOCK, 'font-sans')} data-testid="held-action-body">
                    {content.body}
                </pre>
            )}
            {content.files.map((file) => (
                <details key={file.path} open={content.files.length === 1}>
                    <summary className="cursor-pointer break-all font-mono text-xs text-text dark:text-text-dark">
                        {file.path}
                    </summary>
                    <pre dir="auto" className={cn(BLOCK, 'mt-1 font-mono')}>
                        {file.body}
                    </pre>
                </details>
            ))}
            {content.rest.length > 0 && (
                <details open>
                    <summary className="cursor-pointer text-xs text-text-secondary dark:text-text-secondary-dark">
                        {t('rest', { count: content.rest.length })}
                    </summary>
                    <dl className="mt-1 space-y-1 text-xs">
                        {content.rest.map(({ key, value }) => (
                            <div key={key}>
                                <dt className="font-mono text-text-secondary dark:text-text-secondary-dark">
                                    {key}
                                </dt>
                                <dd>
                                    <pre dir="auto" className={cn(BLOCK, 'font-mono')}>
                                        {value}
                                    </pre>
                                </dd>
                            </div>
                        ))}
                    </dl>
                </details>
            )}
        </>
    );
}

/** An action its safety level stopped: exactly what will be done, and what became of it. */
export function HeldActionCard({ proposal }: { proposal: AgentActionProposal }) {
    const content = heldActionContent(proposal);
    return (
        <div
            className="mt-2 space-y-2 text-text-secondary dark:text-text-secondary-dark"
            data-testid={`held-action-${proposal.id}`}
        >
            <ChangedNote proposal={proposal} />
            {content && <Content content={content} />}
            <StateLine proposal={proposal} />
        </div>
    );
}
