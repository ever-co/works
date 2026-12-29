'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import type { RunLedgerRow, RunReceiptFailure } from '@ever-works/contracts';
import { getAgentTimeLimitAction } from '@/app/actions/agents';
import {
    isLongestTimeLimit,
    longerTimeLimits,
    timeLimitInForce,
    type AgentTimeLimit,
    type TimedRunKind,
} from '@/components/agents/agent-time-limit.shared';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/lib/constants';
import { useTimeLimitText } from '@/lib/hooks/use-time-limit-text';
import { RaiseTimeLimitDialog } from './RaiseTimeLimitDialog';
import { isKnownFailureCode } from './runs.shared';

/** Why a run failed, in words. The exact error stands below it. */
export function RunFailureReason({ failure }: { failure: RunReceiptFailure }) {
    const t = useTranslations('dashboard.runsPage.receipt');
    if (!isKnownFailureCode(failure.code)) return null;

    return (
        <div className="space-y-1 text-text dark:text-text-dark" data-testid="run-receipt-reason">
            <p className="text-sm">{t(`failure.${failure.code}`)}</p>
            {failure.code === 'timeout' && <TimeLimitOfRun failure={failure} />}
        </div>
    );
}

function TimeLimitOfRun({ failure }: { failure: RunReceiptFailure }) {
    const t = useTranslations('dashboard.runsPage.receipt.timeLimit');
    const limitText = useTimeLimitText();
    if (failure.effectiveTimeoutSeconds === null) return null;

    const limit = limitText(failure.effectiveTimeoutSeconds);
    const isOwnLimit = failure.timeoutSource === 'agent';
    return (
        <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
            {isOwnLimit ? t('wasOwn', { limit }) : t('wasDefault', { limit })}
        </p>
    );
}

interface ActionsProps {
    row: Pick<RunLedgerRow, 'agentId' | 'agentName' | 'taskId'>;
    failure: RunReceiptFailure;
}

type Loaded = { agentId: string; limit: AgentTimeLimit | null };

/** What to do about a run that hit its time limit: give its Agent more, or split the work. */
export function RunTimeLimitActions({ row, failure }: ActionsProps) {
    const t = useTranslations('dashboard.runsPage.receipt.timeLimit');
    const { agentId } = row;
    const [loaded, setLoaded] = useState<Loaded | null>(null);

    useEffect(() => {
        let cancelled = false;
        getAgentTimeLimitAction(agentId)
            .catch(() => null)
            .then((limit) => {
                if (!cancelled) setLoaded({ agentId, limit });
            });
        return () => {
            cancelled = true;
        };
    }, [agentId]);

    if (loaded?.agentId !== agentId) {
        return (
            <p
                className="flex items-center gap-2 text-xs text-text-muted"
                role="status"
                data-testid="run-time-limit-loading"
            >
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                {t('loading')}
            </p>
        );
    }
    if (!loaded.limit) {
        return (
            <div className="space-y-2">
                <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                    {t('loadFailed')}
                </p>
                <OpenAgentButton href={ROUTES.DASHBOARD_AGENT_SETTINGS(agentId)} />
            </div>
        );
    }
    return (
        <TimeLimitChoice
            row={row}
            limitOfRun={failure.effectiveTimeoutSeconds}
            limit={loaded.limit}
            onChanged={(limit) => setLoaded({ agentId, limit })}
        />
    );
}

function OpenAgentButton({ href }: { href: string }) {
    const t = useTranslations('dashboard.runsPage.receipt.timeLimit');
    return (
        <Button variant="ghost" size="sm" href={href} data-testid="run-time-limit-open-agent">
            {t('openAgent')}
        </Button>
    );
}

interface ChoiceProps {
    row: ActionsProps['row'];
    limitOfRun: number | null;
    limit: AgentTimeLimit;
    onChanged: (limit: AgentTimeLimit) => void;
}

function TimeLimitChoice({ row, limitOfRun, limit, onChanged }: ChoiceProps) {
    const t = useTranslations('dashboard.runsPage.receipt.timeLimit');
    const tTable = useTranslations('dashboard.runsPage.table');
    const limitText = useTimeLimitText();
    const [isRaising, setIsRaising] = useState(false);

    const kind: TimedRunKind = row.taskId ? 'task' : 'scheduled';
    const inForce = timeLimitInForce(limit, kind);
    const canGetMore = longerTimeLimits(limit, kind).length > 0;
    const hasChangedSince = inForce !== limitOfRun;
    const agentPage = limit.canEdit
        ? ROUTES.DASHBOARD_AGENT_SETTINGS(row.agentId)
        : ROUTES.DASHBOARD_AGENT(row.agentId);

    return (
        <div className="space-y-2 text-xs text-text-secondary dark:text-text-secondary-dark">
            {hasChangedSince && (
                <p data-testid="run-time-limit-now">{t('nowIs', { limit: limitText(inForce) })}</p>
            )}
            {isLongestTimeLimit(inForce) && (
                <p data-testid="run-time-limit-maximum">
                    {t('atMaximum', { limit: limitText(inForce) })}
                </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
                {canGetMore && (
                    <Button
                        size="sm"
                        disabled={!limit.canEdit}
                        aria-describedby={limit.canEdit ? undefined : 'run-time-limit-denied'}
                        onClick={() => setIsRaising(true)}
                        data-testid="run-time-limit-raise"
                    >
                        {t('raise')}
                    </Button>
                )}
                <OpenAgentButton href={agentPage} />
            </div>
            {canGetMore && !limit.canEdit && <p id="run-time-limit-denied">{t('noPermission')}</p>}
            {canGetMore && (
                <RaiseTimeLimitDialog
                    agentId={row.agentId}
                    agentName={row.agentName ?? tTable('unknownAgent')}
                    kind={kind}
                    limit={limit}
                    isOpen={isRaising}
                    onClose={() => setIsRaising(false)}
                    onChanged={(ownSeconds) => onChanged({ ...limit, ownSeconds })}
                />
            )}
        </div>
    );
}
