'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Square } from 'lucide-react';
import { useStopWorkflowRun, type StopRunRequest } from './use-stop-workflow-run';

/** The Stop button of a workflow run, for a list row and for the run itself. */
export function StopWorkflowRunButton({
    name,
    stopping,
    onStop,
}: {
    /** What is stopped, for a screen reader: the workflow or the run. */
    name: string;
    stopping: boolean;
    onStop: () => void;
}) {
    const t = useTranslations('dashboard.catalogPage.workflows.stop');
    return (
        <button
            type="button"
            data-testid="workflow-run-stop"
            onClick={onStop}
            disabled={stopping}
            aria-label={t('aria', { name })}
            className="inline-flex items-center gap-1 rounded-md border border-border dark:border-border-dark px-3 py-1 text-xs font-medium hover:bg-surface-secondary dark:hover:bg-white/9 disabled:opacity-50"
        >
            <Square className="h-3 w-3" aria-hidden="true" />
            {stopping ? t('stopping') : t('button')}
        </button>
    );
}

/**
 * Stop in the header of one run. It stays mounted after the run has ended, so
 * that a refusal ("already ended") can still be read; a run that was stopped
 * says so itself.
 */
export function StopWorkflowRun({
    name,
    stoppable,
    ...request
}: StopRunRequest & { name: string; stoppable: boolean }) {
    const [error, setError] = useState<string | null>(null);
    const { stop, stoppingRunId } = useStopWorkflowRun((_request, feedback) => {
        setError(feedback.tone === 'error' ? feedback.text : null);
    });

    return (
        <>
            {stoppable && (
                <StopWorkflowRunButton
                    name={name}
                    stopping={stoppingRunId === request.runId}
                    onStop={() => void stop(request)}
                />
            )}
            {error && (
                <p role="alert" className="w-full text-xs text-danger">
                    {error}
                </p>
            )}
        </>
    );
}
