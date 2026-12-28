import 'server-only';
import { listAgentOptionsAction } from '@/app/actions/agents';
import type { AgentPickerOption } from '@/lib/api/agents.shared';

export interface WorkflowEditorAgents {
    agents: AgentPickerOption[];
    agentsFailed: boolean;
}

/** A failed read leaves the pickers empty and must not take the form away. */
export async function readWorkflowEditorAgents(): Promise<WorkflowEditorAgents> {
    try {
        const agents = await listAgentOptionsAction();
        return { agents, agentsFailed: false };
    } catch {
        return { agents: [], agentsFailed: true };
    }
}
