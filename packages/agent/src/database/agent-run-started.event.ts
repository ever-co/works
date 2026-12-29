/**
 * The in-process event `AgentRunRepository.markStarted` raises when an
 * `agent_runs` row becomes `running`, in the cloud and on a person's own
 * computer. A job that is retried claims its run again and raises it again.
 *
 * Same posture as {@link ./agent-run-terminal.event}: no runtime imports, the
 * emitter is optional, and a listener that fails never fails the claim.
 */
export const AGENT_RUN_STARTED_EVENT = 'agent-run.started' as const;

export interface AgentRunStartedEvent {
    runId: string;
}
