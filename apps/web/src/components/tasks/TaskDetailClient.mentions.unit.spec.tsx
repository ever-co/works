import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationMentionCandidate } from '@ever-works/contracts';

/**
 * Mentioning somebody in the chat of the Task page: the picker opens on `@`, offers the people
 * and Agents the API names for this Task, and writes the short name the chat reads. Every
 * section around the chat is stubbed.
 */

const actions = vi.hoisted(() => ({
    postTaskChatAction: vi.fn(),
    listTaskMentionCandidatesAction: vi.fn(),
}));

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
    ...actions,
    transitionTaskAction: vi.fn(),
    updateTaskAction: vi.fn(),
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
vi.mock('./RunWithAgentMenu', () => ({ RunWithAgentMenu: () => <button>Run</button> }));
vi.mock('./TaskDecisionConflicts', () => ({ TaskDecisionConflicts: () => null }));
vi.mock('./TaskDeleteButton', () => ({ TaskDeleteButton: () => null }));
vi.mock('./AgentSelect', () => ({ AgentSelect: () => null }));
vi.mock('./TaskExtraReposPicker', () => ({ TaskExtraReposPicker: () => null }));
vi.mock('./MissionSelect', () => ({ MissionSelect: () => null }));
vi.mock('./IdeaSelect', () => ({ IdeaSelect: () => null }));
vi.mock('./WorkSelect', () => ({ WorkSelect: () => null }));

import {
    confirmedMentionCandidates,
    MENTION_PICKER_DEBOUNCE_MS,
} from '@/lib/hooks/use-mention-candidates';
import { TaskDetailClient } from './TaskDetailClient';

const paul: ConversationMentionCandidate = {
    type: 'user',
    id: 'u-paul',
    slug: 'paul-martin',
    name: 'Paul Martin',
    status: null,
};
const writer: ConversationMentionCandidate = {
    type: 'agent',
    id: 'a-writer',
    slug: 'page-writer',
    name: 'Page Writer',
    status: 'active',
};

function renderChat(): HTMLTextAreaElement {
    render(
        <TaskDetailClient
            task={
                {
                    id: 't1',
                    slug: 'T-1',
                    title: 'Update the price page',
                    status: 'todo',
                    priority: 'p3',
                    description: '',
                    labels: [],
                    workId: null,
                    createdAt: '2026-11-11T09:00:00.000Z',
                    updatedAt: '2026-11-11T09:00:00.000Z',
                } as never
            }
            initialChat={[]}
        />,
    );
    return screen.getByPlaceholderText('dashboard.tasksPage.detail.draftPlaceholder');
}

async function type(box: HTMLTextAreaElement, text: string): Promise<void> {
    fireEvent.change(box, { target: { value: text } });
    await act(async () => {
        await vi.advanceTimersByTimeAsync(MENTION_PICKER_DEBOUNCE_MS + 1);
    });
}

describe('TaskDetailClient: mentioning somebody in the chat', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        actions.listTaskMentionCandidatesAction.mockResolvedValue([paul, writer]);
        actions.postTaskChatAction.mockImplementation(async (_id: string, body: string) => ({
            id: 'm1',
            taskId: 't1',
            authorType: 'user',
            authorId: 'u-marie',
            body,
            createdAt: '2026-11-11T09:00:00.000Z',
        }));
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.clearAllMocks();
    });

    it('writes the short name of the person picked, and sends it', async () => {
        const box = renderChat();

        await type(box, 'Can you check, @pa');
        expect(actions.listTaskMentionCandidatesAction).toHaveBeenCalledWith('t1', 'pa');
        expect(screen.getAllByRole('option')).toHaveLength(2);
        fireEvent.keyDown(box, { key: 'Enter' });

        expect(box.value).toBe('Can you check, @paul-martin ');
        expect(screen.queryByRole('option')).toBeNull();
        vi.useRealTimers();
        fireEvent.submit(box.form as HTMLFormElement);
        await waitFor(() =>
            expect(actions.postTaskChatAction).toHaveBeenCalledWith(
                't1',
                'Can you check, @paul-martin',
            ),
        );
        await waitFor(() => expect(box.value).toBe(''));
    });

    it('picks an Agent with a click', async () => {
        const box = renderChat();

        await type(box, '@');
        fireEvent.click(screen.getByRole('option', { name: /Page Writer/ }));

        expect(box.value).toBe('@page-writer ');
    });

    it('closes on Escape and keeps the text as typed', async () => {
        const box = renderChat();

        await type(box, 'Ask @pa');
        fireEvent.keyDown(box, { key: 'Escape' });

        expect(screen.queryByRole('option')).toBeNull();
        expect(box.value).toBe('Ask @pa');
    });

    it('says so when the names could not be read', async () => {
        actions.listTaskMentionCandidatesAction.mockResolvedValue(null);
        const box = renderChat();

        await type(box, '@pa');

        expect(screen.getByText('dashboard.aiChat.mentions.loadFailed')).toBeInTheDocument();
        expect(screen.queryByRole('option')).toBeNull();
    });

    it('asks again each time, and keeps its names out of the AI chat', async () => {
        const box = renderChat();

        await type(box, '@pa');
        await type(box, '');
        await type(box, '@pa');

        expect(actions.listTaskMentionCandidatesAction).toHaveBeenCalledTimes(2);
        expect(confirmedMentionCandidates()).toEqual([]);
    });
});
