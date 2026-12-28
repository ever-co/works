import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TaskChatMessage } from '@/lib/api/tasks';

/** A corrected message on the Task page. Every section around the chat is stubbed. */

const editTaskChatAction = vi.hoisted(() => vi.fn());

vi.mock('next-intl', () => ({
    useTranslations: (area: string) => (key: string) => `${area}.${key}`,
    useLocale: () => 'en',
}));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    Link: ({ children, href }: { children?: React.ReactNode; href?: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/tasks', () => ({
    editTaskChatAction,
    listTaskMentionCandidatesAction: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/app/actions/dashboard/conversations', () => ({ listMentionCandidates: vi.fn() }));
vi.mock('@/components/record-visibility', () => ({ RecordVisibilityPanel: () => null }));
vi.mock('@/components/markdown/CollapsibleMarkdown', () => ({ CollapsibleMarkdown: () => null }));
vi.mock('@/components/markdown/MarkdownField', () => ({ MarkdownField: () => null }));
vi.mock('@/components/skills/SlashCommandAutocomplete', () => ({
    SlashCommandPopup: () => null,
    useSlashCommands: () => ({ handleKeyDown: vi.fn() }),
}));
vi.mock('./TaskScheduleSection', () => ({ TaskScheduleSection: () => null }));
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
vi.mock('./RunWithAgentMenu', () => ({ RunWithAgentMenu: () => <button>Run</button> }));
vi.mock('./TaskDecisionConflicts', () => ({ TaskDecisionConflicts: () => null }));
vi.mock('./TaskDeleteButton', () => ({ TaskDeleteButton: () => null }));
vi.mock('./AgentSelect', () => ({ AgentSelect: () => null }));
vi.mock('./TaskExtraReposPicker', () => ({ TaskExtraReposPicker: () => null }));
vi.mock('./MissionSelect', () => ({ MissionSelect: () => null }));
vi.mock('./IdeaSelect', () => ({ IdeaSelect: () => null }));
vi.mock('./WorkSelect', () => ({ WorkSelect: () => null }));

import { TaskDetailClient } from './TaskDetailClient';

const now = new Date().toISOString();
const message = {
    id: 'm-1',
    taskId: 't1',
    authorType: 'user',
    authorId: 'u-omar',
    body: 'See the old page',
    createdAt: now,
    editedAt: null,
} as TaskChatMessage;
const task = {
    id: 't1',
    slug: 'T-1',
    title: 'Update the price page',
    status: 'todo',
    priority: 'p3',
    description: '',
    labels: [],
    workId: null,
    createdAt: now,
    updatedAt: now,
} as never;

describe('TaskDetailClient: correcting your own message', () => {
    it('shows the new text in its place and says that it was edited', async () => {
        const edited = { ...message, body: 'See the new page', editedAt: now };
        editTaskChatAction.mockResolvedValue({ ok: true, edited });
        render(<TaskDetailClient task={task} meId="u-omar" initialChat={[message]} />);

        fireEvent.click(screen.getByTestId('task-chat-edit'));
        fireEvent.change(screen.getByTestId('task-chat-edit-field'), {
            target: { value: 'See the new page' },
        });
        await act(async () => {
            fireEvent.click(
                screen.getByRole('button', { name: 'dashboard.tasksPage.chatEdit.save' }),
            );
        });

        expect(screen.getByText('See the new page')).toBeInTheDocument();
        expect(screen.queryByText('See the old page')).toBeNull();
        expect(screen.getByText(/dashboard\.tasksPage\.detail\.edited/)).toBeInTheDocument();
    });
});
