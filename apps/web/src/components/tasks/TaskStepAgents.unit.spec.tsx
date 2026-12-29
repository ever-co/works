import { useEffect, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TaskTemplateRow, TaskTemplateStepAgent } from '@/lib/api/task-templates.shared';

const { readStepAgentsAction, createReadyMadeAgentAction } = vi.hoisted(() => ({
    readStepAgentsAction: vi.fn(),
    createReadyMadeAgentAction: vi.fn(),
}));

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, vars?: { name?: string }) =>
        vars?.name ? `${key}:${vars.name}` : key,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: 'a',
    useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock('@/app/actions/task-templates', () => ({
    readStepAgentsAction,
    deleteTaskTemplateAction: vi.fn(),
}));
vi.mock('@/app/actions/agent-templates', () => ({ createReadyMadeAgentAction }));
vi.mock('@/components/tasks/AgentSelect', () => ({
    AGENT_READ_LIMIT: 101,
    AgentSelect: (props: {
        value: string;
        onValueChange: (value: string) => void;
        noneLabel: string;
        preloadedAgents: Array<{ id: string; name: string }>;
        testId: string;
    }) => (
        <select
            value={props.value}
            onChange={(event) => props.onValueChange(event.target.value)}
            data-testid={props.testId}
        >
            <option value="">{props.noneLabel}</option>
            {props.preloadedAgents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                    {agent.name}
                </option>
            ))}
        </select>
    ),
}));

import { TaskStepAgents } from './TaskStepAgents';
import { TaskWorkflowTemplatesList } from './TaskWorkflowTemplatesList';
import { chosenStepAgents, type StepAgentChoices } from './task-step-agents';

const TEMPLATE = {
    id: 'template-1',
    name: 'Plan, build, review',
    description: null,
    steps: [
        { id: 's0', templateId: 'template-1', position: 0, title: 'Plan the work' },
        { id: 's1', templateId: 'template-1', position: 1, title: 'Update the wiki' },
    ],
} as unknown as TaskTemplateRow;

const PLANNER = { id: 'planner', name: 'Petra’s Planner', status: 'paused' as const };
const OTHER = { id: 'other', name: 'Other', slug: 'other', status: 'active' as const };
const LIBRARIAN = { slug: 'starter-librarian', name: 'Librarian' };

const STEPS: TaskTemplateStepAgent[] = [
    { position: 0, agent: PLANNER, readyMade: { slug: 'starter-planner', name: 'Planner' } },
    { position: 1, agent: null, readyMade: LIBRARIAN },
];

function answerWith(steps: TaskTemplateStepAgent[]) {
    return { success: true, templates: [{ templateId: 'template-1', steps }], agents: [OTHER] };
}

const onChosen = vi.fn<(choices: StepAgentChoices) => void>();
/** What the form would send now. */
const sent = () => onChosen.mock.lastCall?.[0] ?? {};

function Form() {
    const [choices, setChoices] = useState<StepAgentChoices>({});
    useEffect(() => onChosen(choices), [choices]);
    return (
        <TaskStepAgents
            template={TEMPLATE}
            workId="work-1"
            missionId={null}
            ideaId={null}
            choices={choices}
            onChoicesChange={setChoices}
            disabled={false}
        />
    );
}

const pickerOf = (position: number) =>
    screen.getByTestId<HTMLSelectElement>(`task-step-agent-${position}`);

describe('who does which step of a workflow', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        readStepAgentsAction.mockResolvedValue(answerWith(STEPS));
    });

    it('shows the Agent of each step, says when it is paused, and sends only what was changed', async () => {
        render(<Form />);
        await waitFor(() => expect(pickerOf(0).value).toBe('planner'));

        expect(pickerOf(1).selectedOptions[0].textContent).toBe('nobody');
        expect(screen.getByText('pausedHint')).toBeTruthy();
        expect(chosenStepAgents(sent())).toBeUndefined();

        fireEvent.change(pickerOf(0), { target: { value: '' } });
        fireEvent.change(pickerOf(1), { target: { value: 'other' } });
        expect(chosenStepAgents(sent())).toEqual({ '0': null, '1': 'other' });

        fireEvent.change(pickerOf(0), { target: { value: 'planner' } });
        expect(chosenStepAgents(sent())).toEqual({ '1': 'other' });
    });

    it('makes the missing Agent and puts it on the step', async () => {
        const librarian = { id: 'librarian', name: 'Librarian', status: 'draft' as const };
        const withLibrarian = [STEPS[0], { ...STEPS[1], agent: librarian }];
        readStepAgentsAction.mockResolvedValueOnce(answerWith(STEPS));
        readStepAgentsAction.mockResolvedValueOnce(answerWith(withLibrarian));
        createReadyMadeAgentAction.mockResolvedValue({ success: true, agentId: 'librarian' });
        render(<Form />);

        fireEvent.click(await screen.findByTestId('task-step-add-1'));

        await waitFor(() => expect(pickerOf(1).value).toBe('librarian'));
        expect(createReadyMadeAgentAction).toHaveBeenCalledWith('starter-librarian');
        expect(screen.queryByTestId('task-step-add-1')).toBeNull();
        expect(screen.queryByTestId('task-step-add-0')).toBeNull();
    });

    it('keeps the steps readable when it could not be loaded', async () => {
        readStepAgentsAction.mockResolvedValue({ success: false });
        render(<Form />);
        expect((await screen.findByRole('alert')).textContent).toContain('loadFailed');
        expect(screen.getByText('Plan the work')).toBeTruthy();
    });

    it('names them in the list of workflows too', () => {
        const stepAgents = [{ templateId: 'template-1', steps: STEPS }];
        render(<TaskWorkflowTemplatesList templates={[TEMPLATE]} stepAgents={stepAgents} />);
        expect(screen.getByText('Petra’s Planner')).toBeTruthy();
        expect(screen.getByText('nobody')).toBeTruthy();
    });
});
