import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';

const actions = vi.hoisted(() => ({
    cancelTaskAction: vi.fn(),
    listWorkingTaskRunsAction: vi.fn(),
    stopTaskRunsAction: vi.fn(),
    transitionTaskBoardAction: vi.fn(),
    postTaskChatAction: vi.fn(),
    updateTaskAction: vi.fn(),
}));
const toast = vi.hoisted(() => ({ info: vi.fn(), success: vi.fn(), error: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    Link: ({ children, href }: { children?: React.ReactNode; href?: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/tasks', () => actions);
vi.mock('@/components/record-visibility', () => ({ RecordVisibilityPanel: () => null }));
vi.mock('@/components/markdown/CollapsibleMarkdown', () => ({ CollapsibleMarkdown: () => null }));
vi.mock('@/components/markdown/MarkdownField', () => ({ MarkdownField: () => null }));
vi.mock('@/components/skills/SlashCommandAutocomplete', () => ({
    SlashCommandPopup: () => null,
    useSlashCommands: () => ({ handleKeyDown: vi.fn() }),
}));
vi.mock('@/components/ai/conversations/MentionPicker', () => ({
    MentionPicker: () => null,
    useMentionPicker: () => ({ update: vi.fn(), handleKeyDown: () => false }),
}));
vi.mock('./TaskScheduleSection', () => ({ TaskScheduleSection: () => null }));
vi.mock('./TaskChatMessageText', () => ({ TaskChatMessageText: () => null }));
vi.mock('./TaskPlanningSection', () => ({ TaskPlanningSection: () => null }));
vi.mock('./TaskSubtasksSection', () => ({ TaskSubtasksSection: () => null }));
vi.mock('./TaskActivitySection', () => ({ TaskActivitySection: () => null }));
vi.mock('./TaskAttachmentsSection', () => ({ TaskAttachmentsSection: () => null }));
vi.mock('./TaskBranchSection', () => ({ TaskBranchSection: () => null }));
vi.mock('./TaskChecksSection', () => ({ TaskChecksSection: () => null }));
vi.mock('./TaskDeliverySection', () => ({ TaskDeliverySection: () => null }));
vi.mock('./TaskCostSection', () => ({ TaskCostSection: () => null }));
vi.mock('./TaskRunControls', () => ({ TaskRunControls: () => null }));
vi.mock('./TaskRunsHistory', () => ({ TaskRunsHistory: () => null }));
vi.mock('./RunWithAgentMenu', () => ({ RunWithAgentMenu: () => null }));
vi.mock('./TaskDecisionConflicts', () => ({ TaskDecisionConflicts: () => null }));
vi.mock('./TaskDeleteButton', () => ({ TaskDeleteButton: () => null }));
vi.mock('./AgentSelect', () => ({ AgentSelect: () => null }));
vi.mock('./TaskExtraReposPicker', () => ({ TaskExtraReposPicker: () => null }));
vi.mock('./MissionSelect', () => ({ MissionSelect: () => null }));
vi.mock('./IdeaSelect', () => ({ IdeaSelect: () => null }));
vi.mock('./WorkSelect', () => ({ WorkSelect: () => null }));

import { TaskDetailClient } from './TaskDetailClient';

const NORA = { id: 'run-1', agentId: 'agent-1', agentName: 'Nora' };
const FINN = { id: 'run-2', agentId: 'agent-2', agentName: 'Finn' };
const CANCELLED = { id: 't1', status: 'cancelled' };

/** Salma opens the Task and picks Cancelled. */
function pickCancelled() {
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <TaskDetailClient
                task={
                    {
                        id: 't1',
                        slug: 'T-1',
                        title: 'Ship it',
                        status: 'in_progress',
                        priority: 'p3',
                        description: '',
                        labels: [],
                        createdAt: '2026-11-11T09:00:00.000Z',
                        updatedAt: '2026-11-11T09:00:00.000Z',
                    } as never
                }
                initialChat={[]}
            />
        </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancelled' }));
}

describe('TaskDetailClient: cancelling a Task an Agent works on', () => {
    beforeEach(() => {
        for (const mock of [...Object.values(actions), ...Object.values(toast)]) mock.mockReset();
        actions.cancelTaskAction.mockResolvedValue({
            ok: true,
            task: CANCELLED,
            runs: { stopped: 0, working: [] },
        });
    });

    it('asks about the run, and stops it when told to', async () => {
        actions.listWorkingTaskRunsAction.mockResolvedValue([NORA]);
        pickCancelled();

        expect(await screen.findByText('Nora is working on this Task.')).toBeInTheDocument();
        expect(actions.cancelTaskAction).not.toHaveBeenCalled();
        const stopToo = screen.getByRole('button', { name: 'Cancel Task and stop the run' });
        expect(stopToo).toHaveFocus();
        fireEvent.click(stopToo);

        await waitFor(() => expect(actions.cancelTaskAction).toHaveBeenCalledWith('t1', 'all'));
        expect(actions.stopTaskRunsAction).not.toHaveBeenCalled();
    });

    it('lets the run go on when only the Task is cancelled', async () => {
        actions.listWorkingTaskRunsAction.mockResolvedValue([NORA, FINN]);
        pickCancelled();

        expect(await screen.findByText('Nora and Finn are working on this Task.')).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel Task only' }));

        await waitFor(() => expect(actions.cancelTaskAction).toHaveBeenCalledWith('t1', 'waiting'));
        expect(toast.info).not.toHaveBeenCalled();
    });

    it('asks nothing when no run works, and tells that the waiting one is out', async () => {
        actions.listWorkingTaskRunsAction.mockResolvedValue([]);
        actions.cancelTaskAction.mockResolvedValue({
            ok: true,
            task: CANCELLED,
            runs: { stopped: 1, working: [] },
        });
        pickCancelled();

        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith(
                'The run that waited was taken out of the queue.',
            ),
        );
        expect(actions.cancelTaskAction).toHaveBeenCalledWith('t1', 'waiting');
        expect(screen.queryByText('Stop the run too?')).toBeNull();
    });

    it('stops the run itself when the API does not stop runs with the Task', async () => {
        actions.listWorkingTaskRunsAction.mockResolvedValue([NORA]);
        actions.cancelTaskAction.mockResolvedValue({ ok: true, task: CANCELLED });
        actions.stopTaskRunsAction.mockResolvedValue([]);
        pickCancelled();
        fireEvent.click(
            await screen.findByRole('button', { name: 'Cancel Task and stop the run' }),
        );

        await waitFor(() => expect(actions.stopTaskRunsAction).toHaveBeenCalledWith([NORA]));
        await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The run was stopped.'));
    });
});
