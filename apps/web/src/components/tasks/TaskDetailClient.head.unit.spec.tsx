import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

/**
 * The head of the Task page on a narrow column: the title, the buttons and what a refused start
 * writes below them stay inside the page. Every section around it is stubbed.
 */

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
    postTaskChatAction: vi.fn(),
    transitionTaskAction: vi.fn(),
    updateTaskAction: vi.fn(),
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

import { TaskDetailClient } from './TaskDetailClient';

function renderTask(title: string) {
    return render(
        <TaskDetailClient
            task={
                {
                    id: 't1',
                    slug: 'T-1',
                    title,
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
}

describe('TaskDetailClient — the way back', () => {
    it('names the list of Tasks as that page names itself', () => {
        renderTask('Compare three soil mixes');
        const back = screen.getByRole('link', { name: 'dashboard.tasksPage.title' });
        expect(back).toHaveAttribute('href', '/tasks');
    });
});

describe('TaskDetailClient — the head on a narrow page', () => {
    it('moves the buttons below the title when both do not fit on one line', () => {
        renderTask('Compare three soil mixes for the balcony guides');
        const title = screen.getByRole('heading', { level: 1 });
        const row = title.parentElement?.parentElement;
        const buttons = screen.getByRole('button', { name: 'Run' }).parentElement;
        expect(row).toHaveClass('flex-wrap');
        expect(row).toContainElement(buttons);
        expect(buttons).toHaveClass('relative', 'grow', 'flex-wrap');
        expect(buttons).not.toHaveClass('shrink-0');
        expect(title.closest('.wrap-break-word')).not.toBeNull();
    });

    it('asks for no more room than the title needs, up to 22rem', () => {
        renderTask('Compare three soil mixes');
        const title = screen.getByRole('heading', { level: 1 });
        const room = title.parentElement;
        expect(room).toHaveAttribute('data-title', 'Compare three soil mixes');
        expect(room).toHaveClass(
            'min-w-0',
            'flex-[999_1_auto]',
            'before:max-w-[22rem]',
            'before:whitespace-nowrap',
            'before:content-[attr(data-title)]',
        );
        expect(title).toHaveClass('w-0', 'min-w-full');
    });

    it('writes the title once for a reader and hides the copy that measures it', () => {
        renderTask('Compare three soil mixes');
        expect(screen.getAllByText('Compare three soil mixes')).toHaveLength(1);
        const room = screen.getByRole('heading', { level: 1 }).parentElement;
        expect(room).toHaveClass('before:invisible', 'before:h-0', 'before:overflow-hidden');
    });
});
