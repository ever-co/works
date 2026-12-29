import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowGraph } from '@ever-works/contracts';
import type { AgentSelectProps } from '@/components/tasks/AgentSelect';
import type { WorkflowRunDetail } from '@/lib/api/workflows.shared';
import messages from '../../../messages/en.json';

const { refresh, saveStepAgentsAction } = vi.hoisted(() => ({
    refresh: vi.fn(),
    saveStepAgentsAction: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({ Link: 'a', useRouter: () => ({ refresh }) }));
vi.mock('@/app/actions/workflows', () => ({
    saveStepAgentsAction,
    stopWorkflowRunAction: vi.fn(),
}));
vi.mock('@/components/tasks/AgentSelect', () => ({
    AgentSelect: ({ id, value, onValueChange, noneLabel }: AgentSelectProps) => (
        <select id={id} value={value} onChange={(event) => onValueChange(event.target.value)}>
            <option value="">{noneLabel}</option>
            <option value="agent-1">Iris</option>
            <option value="agent-2">Theo</option>
        </select>
    ),
}));

import { agentStepsOf, withStepAgents } from './workflow-step-agents';
import { WorkflowRunTrace } from './WorkflowRunTrace';
import { WorkflowStepAgents } from './WorkflowStepAgents';

const graph: WorkflowGraph = {
    id: 'g-1',
    entryNodeId: 'n1',
    nodes: [
        { id: 'n1', kind: 'ai.ask', config: { prompt: 'What is new?' } },
        {
            id: 'n2',
            name: 'Write the summary',
            kind: 'agent.delegate',
            config: { objective: 'Summarise' },
        },
    ],
    edges: [{ id: 'e1', kind: 'sequential', from: 'n1', to: 'n2' }],
};

function show(node: React.ReactNode) {
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            {node}
        </NextIntlClientProvider>,
    );
}

const NOT_CHOSEN = 'Step “Write the summary” gives work to an Agent. Choose which one.';

describe('the Agents of the steps of a saved workflow', () => {
    beforeEach(() => {
        refresh.mockReset();
        saveStepAgentsAction.mockReset().mockResolvedValue({ success: true });
    });

    it('puts the chosen Agent into its step and leaves the other steps as they are', () => {
        const changed = withStepAgents(graph, { n1: 'agent-9', n2: 'agent-1' });

        expect(changed.nodes[0]).toBe(graph.nodes[0]);
        expect(changed.nodes[1].config).toEqual({ objective: 'Summarise', agentId: 'agent-1' });
    });

    it('asks for the Agent of a step that has none, then saves it', async () => {
        show(<WorkflowStepAgents workflowId="wf-1" steps={agentStepsOf(graph)} />);

        const save = screen.getByRole('button', { name: 'Save' });
        expect(screen.getByText(NOT_CHOSEN)).toBeTruthy();
        expect(save).toHaveProperty('disabled', true);

        fireEvent.change(screen.getByLabelText('Write the summary'), {
            target: { value: 'agent-1' },
        });
        expect(screen.queryByText(NOT_CHOSEN)).toBeNull();
        fireEvent.click(save);

        await waitFor(() => expect(refresh).toHaveBeenCalled());
        expect(saveStepAgentsAction).toHaveBeenCalledWith('wf-1', { n2: 'agent-1' });
    });

    it('sends only the step that was changed, so a change somebody made meanwhile stays', async () => {
        const steps = [
            { id: 'n1', name: 'Collect', agentId: 'agent-1' },
            { id: 'n2', name: 'Write the summary', agentId: 'agent-1' },
        ];
        show(<WorkflowStepAgents workflowId="wf-1" steps={steps} />);

        fireEvent.change(screen.getByLabelText('Write the summary'), {
            target: { value: 'agent-2' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(refresh).toHaveBeenCalled());
        expect(saveStepAgentsAction).toHaveBeenCalledWith('wf-1', { n2: 'agent-2' });
    });

    it('names the step whose Agent is gone when saving is refused', async () => {
        saveStepAgentsAction.mockResolvedValue({
            success: false,
            code: 'agent-not-found',
            stepId: 'n2',
            error: 'refused',
        });
        show(<WorkflowStepAgents workflowId="wf-1" steps={agentStepsOf(graph)} />);

        fireEvent.change(screen.getByLabelText('Write the summary'), {
            target: { value: 'agent-1' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));

        const alert = await screen.findByRole('alert');
        expect(alert.textContent).toBe(
            'The Agent of step “Write the summary” is not there any more.',
        );
    });

    it('says in the run why the step could not start', () => {
        const run: WorkflowRunDetail = {
            id: 'run-1',
            workflowId: 'wf-1',
            status: 'failed',
            stepCount: 2,
            createdAt: '2026-12-28T10:00:00.000Z',
            errorMessage: 'technical reason',
            failureCode: 'agent-not-chosen',
            failedNodeId: 'n2',
            trace: { visited: [], nodes: [], traversedEdges: [], decisions: [], errors: [] },
        };
        show(<WorkflowRunTrace run={run} graph={graph} />);

        expect(screen.getByRole('alert').textContent).toBe(NOT_CHOSEN);
    });
});
