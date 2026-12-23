import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { hiddenServerError } from '@/lib/__tests__/hidden-server-error';

/**
 * A refused move or Work change reaches the Task page as a production build hands it over:
 * React's text in place of the message. The page shows its own text then, never React's.
 */

const { transitionTaskAction, updateTaskAction, workSelect } = vi.hoisted(() => ({
    transitionTaskAction: vi.fn(),
    updateTaskAction: vi.fn(),
    workSelect: { onValueChange: null as null | ((next: string) => void) },
}));

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'en',
}));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    Link: ({ children, href }: { children?: React.ReactNode; href?: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/tasks', () => ({
    postTaskChatAction: vi.fn(),
    transitionTaskAction,
    updateTaskAction,
}));
vi.mock('@/components/record-visibility', () => ({ RecordVisibilityPanel: () => null }));
vi.mock('@/components/markdown/CollapsibleMarkdown', () => ({ CollapsibleMarkdown: () => null }));
vi.mock('@/components/markdown/MarkdownField', () => ({ MarkdownField: () => null }));
vi.mock('@/components/skills/SlashCommandAutocomplete', () => ({
    SlashCommandPopup: () => null,
    useSlashCommands: () => ({ handleKeyDown: vi.fn() }),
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
vi.mock('./WorkSelect', () => ({
    WorkSelect: (props: { onValueChange: (next: string) => void }) => {
        workSelect.onValueChange = props.onValueChange;
        return null;
    },
}));

import { TaskDetailClient } from './TaskDetailClient';

function renderTask() {
    render(
        <TaskDetailClient
            task={
                {
                    id: 't1',
                    slug: 'T-1',
                    title: 'Ship it',
                    status: 'todo',
                    priority: 'p3',
                    description: '',
                    labels: [],
                    workId: 'w-own',
                    createdAt: '2026-11-11T09:00:00.000Z',
                    updatedAt: '2026-11-11T09:00:00.000Z',
                } as never
            }
            initialChat={[]}
        />,
    );
}

describe("TaskDetailClient: a refusal hidden by a production build shows the page's text", () => {
    it('for a status move', async () => {
        transitionTaskAction.mockRejectedValueOnce(hiddenServerError());
        renderTask();
        fireEvent.click(screen.getByRole('button', { name: 'in_progress' }));
        expect(await screen.findByText('Transition failed')).toBeInTheDocument();
        expect(screen.queryByText(/Minified React error/)).not.toBeInTheDocument();
    });

    it('for a Work change', async () => {
        updateTaskAction.mockRejectedValueOnce(hiddenServerError());
        renderTask();
        act(() => workSelect.onValueChange?.('w-other'));
        await waitFor(() => expect(screen.getByText('workUpdateError')).toBeInTheDocument());
        expect(screen.queryByText(/Minified React error/)).not.toBeInTheDocument();
    });
});
