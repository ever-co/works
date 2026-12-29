'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { stopWorkflowRunAction, type StopWorkflowRunActionResult } from '@/app/actions/workflows';
import { useRouter } from '@/i18n/navigation';
import { stoppedRunMessage } from './workflow-pages';

export interface StopRunRequest {
    readonly workflowId: string;
    readonly runId: string;
    /** How many nodes the workflow has, for "step 3 of 12". */
    readonly nodeCount: number;
}

export interface StopRunFeedback {
    readonly tone: 'ok' | 'error';
    readonly text: string;
}

/** Stops a workflow run, says how it went and reads the page again when the run has changed. */
export function useStopWorkflowRun(
    onFeedback: (request: StopRunRequest, feedback: StopRunFeedback) => void,
) {
    const t = useTranslations('dashboard.catalogPage.workflows.stop');
    const apiErrorsT = useTranslations('api.errors');
    const router = useRouter();
    const [stoppingRunId, setStoppingRunId] = useState<string | null>(null);

    const describe = (
        request: StopRunRequest,
        result: StopWorkflowRunActionResult,
    ): StopRunFeedback => {
        if (result.success) {
            const message = stoppedRunMessage(result.stepCount, request.nodeCount);
            return { tone: 'ok', text: t(message.key, message.values) };
        }
        if (result.problem === 'failed') {
            return { tone: 'error', text: t('failed', { reason: result.error }) };
        }
        return { tone: 'error', text: t(result.problem) };
    };

    const stop = async (request: StopRunRequest): Promise<void> => {
        setStoppingRunId(request.runId);
        try {
            const result = await stopWorkflowRunAction(request.workflowId, request.runId);
            onFeedback(request, describe(request, result));
            // After a failed Stop nothing has changed. Reading the page again from
            // an API in trouble would replace the message with the page's own error.
            const nothingChanged = !result.success && result.problem === 'failed';
            if (!nothingChanged) router.refresh();
        } catch {
            // The browser got no answer. Reading the page again would replace
            // it with the browser's own error page.
            onFeedback(request, { tone: 'error', text: apiErrorsT('noAnswerToChange') });
        } finally {
            setStoppingRunId(null);
        }
    };

    return { stop, stoppingRunId };
}
