'use client';

import { useId, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Zap } from 'lucide-react';
import { toast } from 'sonner';
import { runAgentNowAction } from '@/app/actions/agents';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import type { AgentStatus } from '@/lib/api/agents.shared';
import { ROUTES } from '@/lib/constants';
import { useAgentRunEnd } from '@/lib/hooks/use-agent-run-end';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { useLostStartToast } from '@/lib/hooks/use-lost-start-toast';
import { isLostAnswer } from '@/lib/lost-answer';
import { openInNewTab } from '@/lib/open-in-new-tab';
import { runNowBlockReason, runNowSkipMessageKey } from './agent-run-now';

interface Props {
    agentId: string;
    status: AgentStatus;
}

/**
 * Starts one run of the Agent now, whatever its heartbeat cadence: a manual
 * Agent has no schedule row to run it from. Disabled, with the reason, for
 * the statuses the API refuses, and while the run it started is open (the
 * API refuses a second one until then).
 */
export function RunAgentNowButton({ agentId, status }: Props) {
    const t = useTranslations('dashboard.agentsPage.settings.identity');
    const answerOf = useAnswerOf();
    const tellLostStart = useLostStartToast();
    const [isStarting, startStarting] = useTransition();
    const [startedRunId, setStartedRunId] = useState<string | null>(null);
    const reasonId = useId();
    const hasStarted = startedRunId !== null;
    const blockReason = runNowBlockReason(status, hasStarted);
    useAgentRunEnd(agentId, startedRunId, () => {
        setStartedRunId(null);
    });
    const isBlocked = blockReason !== null;

    const runNow = () => {
        startStarting(async () => {
            try {
                const result = await answerOf(runAgentNowAction(agentId));
                if (isLostAnswer(result)) {
                    tellLostStart(result.error, () =>
                        openInNewTab(ROUTES.DASHBOARD_AGENT_ACTIVITY(agentId)),
                    );
                    return;
                }
                if (!result.ok) {
                    // The API's refusal text is English and written for operators,
                    // so the page shows its own translated line instead.
                    toast.error(t('runRefused'));
                    return;
                }
                if (result.outcome === 'dispatched') {
                    setStartedRunId(result.runId ?? null);
                    toast.success(t('runStarted'));
                    return;
                }
                toast.info(t(runNowSkipMessageKey(result.reason)));
            } catch {
                toast.error(t('runFailed'));
            }
        });
    };

    const renderButton = (describedBy?: string) => (
        <Button
            variant="secondary"
            size="sm"
            onClick={runNow}
            loading={isStarting}
            disabled={isBlocked}
            aria-describedby={describedBy}
            className="gap-1.5 px-2.5 py-1 text-xs"
            data-testid="agent-run-now"
        >
            <Zap className="h-3.5 w-3.5" />
            {t('runNow')}
        </Button>
    );

    if (!isBlocked) {
        return renderButton();
    }
    return (
        <Tooltip content={t(blockReason)} position="bottom">
            {renderButton(reasonId)}
            <span id={reasonId} className="sr-only" data-testid="agent-run-now-reason">
                {t(blockReason)}
            </span>
        </Tooltip>
    );
}
