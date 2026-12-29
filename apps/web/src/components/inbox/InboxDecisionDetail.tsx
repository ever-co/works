'use client';

import {
    Archive,
    ArchiveRestore,
    ArrowLeft,
    ArrowRight,
    Bot,
    ExternalLink,
    PauseCircle,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { ShowDateTime } from '@/components/ui/show-datetime';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';
import {
    decisionConfidencePercent,
    type InboxDecision,
    type InboxReplyOutcome,
    type InboxUndoOutcome,
} from '@/lib/api/inbox.shared';
import type { AgentActionRiskFlag } from '@/lib/api/agent-approvals';
import { replyToHeldActionAction } from '@/app/actions/dashboard/inbox';
import { HeldActionCard, useHeldActionApproveLabel } from '@/components/approvals/HeldActionCard';
import { isHeldActionOver } from '@/components/approvals/held-action.shared';
import type { ReplyInboxInput } from '@/lib/api/inbox';
import { InboxAnswerSummary } from './InboxAnswerSummary';
import { InboxAnswerUndo } from './InboxAnswerUndo';
import { InboxFleetSource } from './InboxFleetSource';
import { InboxIntegrationSource } from './InboxIntegrationSource';
import { InboxSessionSource } from './InboxSessionSource';
import { InboxReplyComposer } from './InboxReplyComposer';
import { InboxWithdrawnAnswers } from './InboxWithdrawnAnswers';
import { useHeldAction } from './use-held-action';

/** What happened to the work behind an answer given in this session. */
export type DecisionOutcomeKey =
    'resumed' | 'injected' | 'queued' | 'failed' | 'none' | 'alreadyDecided';

interface InboxDecisionDetailProps {
    decision: InboxDecision;
    /** 1-based position in the loaded queue, or null when it left the queue (answered). */
    position: number | null;
    total: number;
    outcome: DecisionOutcomeKey | null;
    onPrevious: (() => void) | null;
    onNext: (() => void) | null;
    onSendingChange: (sending: boolean) => void;
    onReplied: (outcome: InboxReplyOutcome) => void;
    onUndone: (outcome: InboxUndoOutcome) => void;
    /** This decision is being archived or restored right now. */
    archiving: boolean;
    /** A decision is being archived or answered: one change at a time. */
    archiveBlocked: boolean;
    onSetArchived: (decision: InboxDecision, archived: boolean) => void;
}

/** The risk flags the approvals block already translates; anything newer shows as-is. */
const KNOWN_RISK_FLAGS: readonly AgentActionRiskFlag[] = [
    'budget_override',
    'destructive',
    'cross_scope',
    'high_fanout',
];

function isKnownRiskFlag(flag: string): flag is AgentActionRiskFlag {
    return (KNOWN_RISK_FLAGS as readonly string[]).includes(flag);
}

const CHIP =
    'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium';

/**
 * My Decisions — the detail pane for one decision: what it is, what is
 * waiting behind it (a parked run or a blocked Task, with links), what the
 * agent already tried, and the answer. Every fact shown here comes from the
 * records the Inbox item already links to; nothing is stored twice.
 *
 * Answering uses the Inbox's own composer with the decision answer rule
 * switched on, so a rejection or a non-recommended choice carries a reason.
 */
export function InboxDecisionDetail({
    decision,
    position,
    total,
    outcome,
    onPrevious,
    onNext,
    onSendingChange,
    onReplied,
    onUndone,
    archiving,
    archiveBlocked,
    onSetArchived,
}: InboxDecisionDetailProps) {
    const t = useTranslations('dashboard.inbox');
    const tDecisions = useTranslations('dashboard.inbox.decisions');
    const tApprovals = useTranslations('dashboard.approvals');
    const context = decision.decision;
    const agentName = context.agentName;
    const confidence = decisionConfidencePercent(context.confidence);
    // An answered decision can be archived afterwards: its answer stays on it.
    const hasAnswer = decision.status === 'answered' || Boolean(decision.answeredAt);

    const approveLabel = useHeldActionApproveLabel();
    const { proposal: held, isUnreadable, reload } = useHeldAction(decision.proposalId ?? null);
    // Its own line says what became of the action, so "no run was waiting" adds nothing.
    const shownOutcome = held && outcome === 'none' ? null : outcome;

    const sendHeldAnswer = async (answer: ReplyInboxInput) => {
        const isApproval = answer.optionId === 'approve';
        const confirmedChange = isApproval ? held?.staleReason : null;
        try {
            const reply = await replyToHeldActionAction(decision.id, {
                ...answer,
                ...(confirmedChange ? { confirmedChange } : {}),
            });
            return reply.ok ? reply.outcome : null;
        } finally {
            reload();
        }
    };

    // Its card says that nobody answered in time, so there is nothing left to choose.
    const isAnswerable = !held || !isHeldActionOver(held);

    const heldAnswer = held && {
        send: sendHeldAnswer,
        optionLabels: { approve: approveLabel(held) },
    };

    return (
        <div className="space-y-5" data-testid="decision-detail">
            <div>
                <div className="flex items-start justify-between gap-3">
                    <h2 className="text-lg font-semibold text-text dark:text-text-dark">
                        {decision.title}
                    </h2>
                    <div className="flex shrink-0 items-center gap-1">
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={onPrevious ?? undefined}
                            disabled={!onPrevious}
                            aria-label={tDecisions('detail.previousDecision')}
                            data-testid="decision-previous"
                        >
                            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                        </Button>
                        {position !== null && (
                            <span
                                className="text-xs tabular-nums text-text-secondary dark:text-text-secondary-dark"
                                data-testid="decision-position"
                            >
                                {tDecisions('detail.positionWalker', { index: position, total })}
                            </span>
                        )}
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={onNext ?? undefined}
                            disabled={!onNext}
                            aria-label={tDecisions('detail.nextDecision')}
                            data-testid="decision-next"
                        >
                            <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                        </Button>
                    </div>
                </div>
                <p className="mt-1 text-xs text-text-secondary dark:text-text-secondary-dark">
                    {t(`kind.${decision.kind}`)}
                    {agentName ? ` · ${agentName}` : ''} ·{' '}
                    <ShowDateTime value={decision.createdAt} />
                </p>
                <InboxFleetSource item={decision} />
                <InboxSessionSource item={decision} />
                {/* Integration inbox push — a question / approval another product filed. */}
                <InboxIntegrationSource item={decision} />
            </div>

            <div className="flex flex-wrap items-center gap-2">
                {context.blocking && (
                    <span
                        className={cn(
                            CHIP,
                            'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200',
                        )}
                        data-testid="decision-blocking"
                    >
                        <PauseCircle className="w-3.5 h-3.5" />
                        {tDecisions('card.blocking')}
                        {' · '}
                        {context.blockingReason === 'run-parked'
                            ? tDecisions('card.blockingRunParked')
                            : tDecisions('card.blockingTaskBlocked')}
                    </span>
                )}
                <span
                    className={cn(
                        CHIP,
                        'border-border bg-surface-secondary text-text-secondary dark:border-white/10 dark:bg-white/6 dark:text-text-secondary-dark',
                    )}
                    data-testid="decision-confidence"
                >
                    {confidence === null
                        ? tDecisions('card.notScored')
                        : tDecisions('card.confidence', { percent: confidence })}
                </span>
                {context.dormant && (
                    <span
                        className={cn(
                            CHIP,
                            'border-border bg-surface-secondary text-text-secondary dark:border-white/10 dark:bg-white/6 dark:text-text-secondary-dark',
                        )}
                        data-testid="decision-dormant"
                    >
                        {tDecisions('card.dormant')}
                    </span>
                )}
            </div>

            {(context.taskId || context.missionId || decision.agentId) && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    {context.taskId && (
                        <Link
                            href={ROUTES.DASHBOARD_TASK(context.taskId)}
                            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            data-testid="decision-task-link"
                        >
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            {context.taskTitle
                                ? `${tDecisions('detail.openTask')}: ${context.taskTitle}`
                                : tDecisions('detail.openTask')}
                        </Link>
                    )}
                    {context.missionId && (
                        <Link
                            href={ROUTES.DASHBOARD_MISSION(context.missionId)}
                            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            data-testid="decision-mission-link"
                        >
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            {tDecisions('detail.openMission')}
                        </Link>
                    )}
                    {decision.agentId && (
                        <Link
                            href={ROUTES.DASHBOARD_AGENT(decision.agentId)}
                            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            data-testid="decision-agent-link"
                        >
                            <Bot className="w-3.5 h-3.5" />
                            {tDecisions('detail.openAgent')}
                        </Link>
                    )}
                </div>
            )}

            <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary dark:text-text-secondary-dark">
                    {tDecisions('detail.whatHappened')}
                </h3>
                <p
                    dir="auto"
                    className="mt-1 whitespace-pre-wrap text-sm text-text dark:text-text-dark"
                >
                    {decision.body}
                </p>
            </section>

            {isUnreadable && decision.status === 'open' && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-danger"
                    data-testid="decision-held-unreadable"
                >
                    <p>{tApprovals('held.unreadable')}</p>
                    <Button variant="secondary" size="sm" onClick={reload}>
                        {tApprovals('held.readAgain')}
                    </Button>
                </div>
            )}

            {held && (
                <section data-testid="decision-held-action">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary dark:text-text-secondary-dark">
                        {tApprovals('held.heading')}
                    </h3>
                    <HeldActionCard proposal={held} />
                </section>
            )}

            {context.attempted.length > 0 && (
                <section data-testid="decision-attempted">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary dark:text-text-secondary-dark">
                        {tDecisions('detail.whatItTried')}
                    </h3>
                    <ul className="mt-1 space-y-1 text-sm text-text dark:text-text-dark">
                        {context.attempted.map((attempt, index) => (
                            <li key={`${attempt.label}-${index}`} className="flex gap-2">
                                <span aria-hidden="true">•</span>
                                <span className="min-w-0">
                                    <span className="font-medium">{attempt.label}</span>
                                    {' — '}
                                    {attempt.outcome}
                                    {attempt.detail ? ` (${attempt.detail})` : ''}
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {context.riskFlags.length > 0 && (
                <section data-testid="decision-risks">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary dark:text-text-secondary-dark">
                        {tDecisions('detail.risks')}
                    </h3>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                        {context.riskFlags.map((flag) => (
                            <span
                                key={flag}
                                className={cn(
                                    CHIP,
                                    'border-red-200 bg-red-50 text-red-800 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-300',
                                )}
                            >
                                {isKnownRiskFlag(flag) ? tApprovals(`riskFlags.${flag}`) : flag}
                            </span>
                        ))}
                    </div>
                </section>
            )}

            {shownOutcome && (
                <div
                    className={cn(
                        'rounded-lg border px-4 py-3 text-sm',
                        shownOutcome === 'failed'
                            ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-300'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200',
                    )}
                    data-testid="decision-outcome"
                    data-outcome={shownOutcome}
                >
                    <p>
                        {shownOutcome === 'resumed'
                            ? agentName
                                ? tDecisions('resolution.resumed', { agent: agentName })
                                : tDecisions('resolution.resumedUnnamed')
                            : tDecisions(`resolution.${shownOutcome}`)}
                    </p>
                    {shownOutcome === 'failed' && context.taskId && (
                        <Link
                            href={ROUTES.DASHBOARD_TASK(context.taskId)}
                            className="mt-2 inline-flex items-center gap-1 text-xs font-medium underline"
                            data-testid="decision-run-now"
                        >
                            {tDecisions('resolution.runNow')}
                        </Link>
                    )}
                </div>
            )}

            <InboxWithdrawnAnswers item={decision} />

            {decision.status === 'open' && (
                <>
                    {context.blocking && (
                        <p
                            className="text-sm text-text-secondary dark:text-text-secondary-dark"
                            data-testid="decision-pending-line"
                        >
                            {agentName
                                ? tDecisions('detail.pendingOne', { agent: agentName })
                                : tDecisions('detail.pendingOneUnnamed')}
                        </p>
                    )}
                    {isAnswerable && (
                        <InboxReplyComposer
                            key={decision.id}
                            item={decision}
                            requireReason
                            onSendingChange={onSendingChange}
                            onReplied={onReplied}
                            {...heldAnswer}
                        />
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border dark:border-border-dark pt-4">
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => onSetArchived(decision, true)}
                            loading={archiving}
                            disabled={archiveBlocked}
                            aria-describedby="decision-archive-hint"
                            data-testid="decision-archive"
                        >
                            {!archiving && <Archive className="w-4 h-4" />}
                            {tDecisions('archive.archive')}
                        </Button>
                        <p
                            id="decision-archive-hint"
                            className="text-xs text-text-secondary dark:text-text-secondary-dark"
                        >
                            {tDecisions('archive.hint')}
                        </p>
                    </div>
                </>
            )}

            {hasAnswer && <InboxAnswerSummary item={decision} />}

            {decision.status === 'answered' && (
                <InboxAnswerUndo
                    key={`${decision.id}:${decision.answeredAt}`}
                    item={decision}
                    agentName={agentName}
                    onSendingChange={onSendingChange}
                    onUndone={onUndone}
                />
            )}

            {decision.status === 'archived' && (
                <div
                    className="space-y-3 rounded-lg border border-border dark:border-border-dark bg-surface-secondary dark:bg-white/4 px-4 py-3 text-sm text-text-secondary dark:text-text-secondary-dark"
                    data-testid="decision-archived-note"
                >
                    {decision.archivedReason === 'source-gone' && (
                        <p data-testid="decision-archived-reason">
                            {tDecisions('archive.sourceGone')}
                        </p>
                    )}
                    {!hasAnswer && <p>{tDecisions('detail.archivedNote')}</p>}
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onSetArchived(decision, false)}
                        loading={archiving}
                        disabled={archiveBlocked}
                        data-testid="decision-restore"
                    >
                        {!archiving && <ArchiveRestore className="w-4 h-4" />}
                        {tDecisions('archive.restore')}
                    </Button>
                </div>
            )}
        </div>
    );
}
