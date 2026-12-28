import { useTranslations } from 'next-intl';
import { CheckCircle2, XCircle } from 'lucide-react';
import type { WorkflowGraph } from '@ever-works/contracts';
import type { WorkflowRunDetail, WorkflowRunNodeTrace } from '@/lib/api/workflows.shared';
import { cn } from '@/lib/utils/cn';
import { StopWorkflowRun } from './StopWorkflowRun';
import { isStoppableRun, stoppedRunMessage } from './workflow-pages';
import { stepAgentProblemText, workflowStepName } from './workflow-step-agents';

function stringifyOutput(output: unknown): string {
    if (typeof output === 'string') return output;
    try {
        return JSON.stringify(output, null, 2) ?? '';
    } catch {
        return String(output);
    }
}

/**
 * One workflow run's trace: which nodes ran and how each ended, the edges it
 * traversed, the choices made at decision nodes, any errors, and the final
 * output as the run recorded it (already capped server-side). A run that waits
 * or runs can be stopped here; a stopped one says how far it came.
 */
export function WorkflowRunTrace({ run, graph }: { run: WorkflowRunDetail; graph: WorkflowGraph }) {
    const t = useTranslations('dashboard.catalogPage.workflows');
    const trace = run.trace;
    const kindOf = new Map(graph.nodes.map((node) => [node.id, node.kind]));
    const hasOutput = run.output !== null && run.output !== undefined && run.output !== '';
    const runName = t('runLabel', { id: run.id.slice(0, 8) });
    const stopped = stoppedRunMessage(run.stepCount, graph.nodes.length);

    /** The reason in the reader's language when the Agent of a step is the problem. */
    const failureText = (
        failure: Pick<WorkflowRunNodeTrace, 'failureCode' | 'error'>,
        nodeId: string | null | undefined,
    ): string | null => {
        const problem = stepAgentProblemText(failure.failureCode);
        if (!problem || !nodeId) return failure.error ?? null;
        const node = graph.nodes.find(({ id }) => id === nodeId);
        const step = node ? workflowStepName(node) : nodeId;
        return t(`stepAgents.${problem}`, { step });
    };
    const runFailure = failureText(
        { failureCode: run.failureCode ?? undefined, error: run.errorMessage ?? undefined },
        run.failedNodeId,
    );

    return (
        <section
            aria-labelledby="workflow-run-trace"
            data-testid="workflow-run-trace"
            data-run-id={run.id}
            className="space-y-4 rounded-lg border border-border dark:border-border-dark bg-surface dark:bg-surface-dark p-4"
        >
            <header className="flex flex-wrap items-baseline gap-2">
                <h2 id="workflow-run-trace" className="text-sm font-semibold">
                    {runName}
                </h2>
                <span data-testid="workflow-run-status" className="text-xs text-text-muted">
                    {t(`runStatus.${run.status}`)} · {t('stepCount', { count: run.stepCount })}
                    {typeof run.durationMs === 'number' && (
                        <> · {t('duration', { seconds: Math.round(run.durationMs / 100) / 10 })}</>
                    )}
                </span>
                <StopWorkflowRun
                    key={run.id}
                    name={runName}
                    workflowId={run.workflowId}
                    runId={run.id}
                    nodeCount={graph.nodes.length}
                    stoppable={isStoppableRun(run.status)}
                />
            </header>

            {run.status === 'cancelled' && (
                <p data-testid="workflow-run-stopped" className="text-sm font-medium">
                    {t(`stop.${stopped.key}`, stopped.values)}
                </p>
            )}

            {runFailure && (
                <p dir="auto" role="alert" className="text-sm text-danger">
                    {runFailure}
                </p>
            )}

            <ol className="space-y-1" data-testid="workflow-trace-nodes">
                {(trace?.nodes ?? []).map((node, index) => (
                    <li
                        key={`${node.nodeId}-${index}`}
                        className="flex flex-wrap items-center gap-3 text-sm"
                    >
                        <span className="w-5 text-end tabular-nums text-text-muted">
                            {index + 1}
                        </span>
                        <span className="font-mono">{node.nodeId}</span>
                        <span className="text-xs text-text-muted">
                            {kindOf.get(node.nodeId) ?? ''}
                        </span>
                        <span
                            className={cn(
                                'inline-flex items-center gap-1 text-xs font-medium',
                                node.ok ? 'text-success' : 'text-danger',
                            )}
                        >
                            {node.ok ? (
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            ) : (
                                <XCircle className="h-3 w-3" aria-hidden="true" />
                            )}
                            {node.ok ? t('nodeOk') : t('nodeFailed')}
                        </span>
                        {node.error && (
                            <span dir="auto" className="text-xs text-danger">
                                {failureText(node, node.nodeId)}
                            </span>
                        )}
                    </li>
                ))}
                {(trace?.nodes ?? []).length === 0 && (
                    <li className="text-sm text-text-muted">{t('none')}</li>
                )}
            </ol>

            <div className="grid gap-4 md:grid-cols-2">
                <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                        {t('edgesTraversed')}
                    </h3>
                    <p className="text-sm font-mono break-words">
                        {(trace?.traversedEdges ?? []).length > 0 ? (
                            <bdi dir="ltr">{trace?.traversedEdges.join(' → ')}</bdi>
                        ) : (
                            t('none')
                        )}
                    </p>
                </div>
                <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                        {t('decisions')}
                    </h3>
                    <ul className="text-sm">
                        {(trace?.decisions ?? []).map((decision, index) => (
                            <li key={`${decision.nodeId}-${index}`}>
                                {t('chose', { node: decision.nodeId, choice: decision.choice })}
                            </li>
                        ))}
                        {(trace?.decisions ?? []).length === 0 && (
                            <li className="text-text-muted">{t('none')}</li>
                        )}
                    </ul>
                </div>
            </div>

            {(trace?.errors ?? []).length > 0 && (
                <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                        {t('errors')}
                    </h3>
                    <ul className="text-sm text-danger">
                        {trace?.errors.map((error, index) => (
                            <li key={index}>{error}</li>
                        ))}
                    </ul>
                </div>
            )}
            {trace?.truncated && <p className="text-xs text-text-muted">{t('traceTruncated')}</p>}

            <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                    {t('output')}
                </h3>
                {hasOutput ? (
                    <pre
                        dir="auto"
                        className="max-h-96 overflow-auto rounded-md bg-surface-secondary dark:bg-white/5 p-3 text-xs"
                    >
                        {stringifyOutput(run.output)}
                    </pre>
                ) : (
                    <p className="text-sm text-text-muted">{t('noOutput')}</p>
                )}
                {run.outputTruncated && (
                    <p className="text-xs text-text-muted">{t('outputTruncated')}</p>
                )}
            </div>
        </section>
    );
}
