import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import type { TaskChatMessage } from '@/lib/api/tasks';

const readTaskChatAction = vi.hoisted(() => vi.fn());
vi.mock('@/app/actions/tasks', () => ({ readTaskChatAction }));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    Link: ({ children, href }: { children?: React.ReactNode; href?: string }) => (
        <a href={href}>{children}</a>
    ),
}));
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

const chat = Array.from(
    { length: 63 },
    (_, index) =>
        ({
            id: `m${index + 1}`,
            taskId: 't1',
            authorType: 'agent',
            authorId: 'agent-1',
            authorName: 'Nora',
            body: `Message number ${index + 1}.`,
            mentions: null,
            attachments: null,
            createdAt: '2026-11-11T09:00:00.000Z',
            editedAt: null,
        }) as TaskChatMessage,
);

function renderTask(shown: TaskChatMessage[], total: number | null) {
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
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
                        createdAt: '2026-11-11T09:00:00.000Z',
                        updatedAt: '2026-11-11T09:00:00.000Z',
                    } as never
                }
                initialChat={shown}
                initialChatTotal={total}
            />
        </NextIntlClientProvider>,
    );
}

describe('TaskDetailClient: a chat of 63 messages', () => {
    it('shows the last one, and the first 13 behind a button', async () => {
        readTaskChatAction.mockResolvedValue({ messages: chat.slice(0, 13), total: null });
        renderTask(chat.slice(13), 63);
        expect(screen.getByText('Message number 63.')).toBeInTheDocument();
        expect(screen.queryByText('Message number 1.')).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'Show earlier messages (13)' }));

        expect(await screen.findByText('Message number 1.')).toBeInTheDocument();
        expect(screen.queryByTestId('task-chat-earlier')).toBeNull();
    });

    it('offers to try again when the earlier ones can not be read', async () => {
        readTaskChatAction.mockResolvedValue(null);
        renderTask(chat.slice(13), 63);
        fireEvent.click(screen.getByTestId('task-chat-earlier'));

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Earlier messages could not be loaded.',
        );
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });

    it('has no button when all messages are shown, or when their number is unknown', () => {
        renderTask(chat.slice(0, 50), null);
        expect(screen.queryByTestId('task-chat-earlier')).toBeNull();
    });
});
