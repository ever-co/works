import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { TaskTemplateRow } from '@/lib/api/task-templates.shared';
import { WorkflowTemplateForm } from './WorkflowTemplateForm';

const mocks = vi.hoisted(() => ({
    create: vi.fn(),
    update: vi.fn(),
    push: vi.fn(),
    toastError: vi.fn(),
}));

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: Record<string, unknown>) => {
        if (!values) return key;
        return `${key}:${Object.values(values).join('/')}`;
    },
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: mocks.toastError } }));

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: mocks.push, refresh: vi.fn() }),
    Link: ({ children, href }: { children?: React.ReactNode; href?: string }) => (
        <a href={href}>{children}</a>
    ),
}));

vi.mock('@/app/actions/task-templates', () => ({
    createTaskTemplateAction: mocks.create,
    updateTaskTemplateAction: mocks.update,
}));

vi.mock('@/app/actions/agents', () => ({ listAgentOptionsAction: vi.fn() }));

const template: TaskTemplateRow = {
    id: 'template-1',
    userId: 'user-1',
    name: 'Release',
    slug: 'release',
    description: null,
    labels: ['release'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    steps: [
        {
            id: 'row-0',
            templateId: 'template-1',
            position: 0,
            title: 'Write the notes',
            prompt: 'All changes since the last release.',
            agentId: null,
            agentTemplateSlug: 'starter-spec-writer',
            requiresApproval: true,
            dependsOn: null,
            workId: 'work-2',
            extraRepos: null,
            createdAt: '2026-01-01T00:00:00.000Z',
        },
    ],
};

function type(testId: string, text: string, index = 0) {
    fireEvent.change(screen.getAllByTestId(testId)[index], { target: { value: text } });
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe('WorkflowTemplateForm', () => {
    it('asks for the missing texts instead of saving', () => {
        render(<WorkflowTemplateForm agents={[]} />);

        fireEvent.click(screen.getByTestId('workflow-save'));

        expect(screen.getByText('errors.nameMissing')).toBeTruthy();
        expect(screen.getByText('errors.stepTitleMissing')).toBeTruthy();
        expect(document.activeElement).toBe(screen.getByTestId('workflow-name'));
        expect(mocks.create).not.toHaveBeenCalled();
    });

    it('creates a workflow whose second step starts after the first', async () => {
        mocks.create.mockResolvedValue({ success: true, template });
        render(<WorkflowTemplateForm agents={[]} />);

        type('workflow-name', 'Release');
        type('workflow-step-title', 'Write the notes');
        fireEvent.click(screen.getByTestId('workflow-add-step'));
        type('workflow-step-title', 'Publish', 1);
        fireEvent.click(screen.getByTestId('workflow-save'));

        await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/tasks/templates'));
        const [values] = mocks.create.mock.calls[0];
        expect(values.name).toBe('Release');
        expect(values.steps.map((step: { dependsOn: number[] }) => step.dependsOn)).toEqual([
            [],
            [0],
        ]);
    });

    it('keeps the hidden parts of a step when an existing workflow is saved', async () => {
        mocks.update.mockResolvedValue({ success: true, template });
        render(<WorkflowTemplateForm template={template} agents={[]} />);

        type('workflow-step-title', 'Write the release notes');
        fireEvent.click(screen.getByTestId('workflow-save'));

        await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
        const [id, values] = mocks.update.mock.calls[0];
        expect(id).toBe('template-1');
        expect(values).not.toHaveProperty('labels');
        expect(values.steps[0]).toMatchObject({
            title: 'Write the release notes',
            prompt: 'All changes since the last release.',
            agentTemplateSlug: 'starter-spec-writer',
            requiresApproval: true,
            workId: 'work-2',
        });
    });

    it('shows a refusal at its step and keeps the form', async () => {
        mocks.update.mockResolvedValue({ success: false, reason: 'work', step: 0 });
        render(<WorkflowTemplateForm template={template} agents={[]} />);

        fireEvent.click(screen.getByTestId('workflow-save'));

        const step = screen.getByTestId('workflow-step');
        expect(await within(step).findByText('errors.workGone')).toBeTruthy();
        expect(mocks.push).not.toHaveBeenCalled();

        // The buttons of the step stay off until the refused save has ended.
        const useTaskWork = within(step).getByRole('button', { name: 'useTaskWork' });
        await waitFor(() => expect(useTaskWork).toHaveProperty('disabled', false));
        fireEvent.click(useTaskWork);
        expect(within(step).queryByText('errors.workGone')).toBeNull();
    });
});
