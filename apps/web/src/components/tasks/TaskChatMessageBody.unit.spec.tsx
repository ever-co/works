import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskChatMessage } from '@/lib/api/tasks';

const editTaskChatAction = vi.fn();
vi.mock('@/app/actions/tasks', () => ({
    editTaskChatAction: (...args: unknown[]) => editTaskChatAction(...args),
    listTaskMentionCandidatesAction: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/app/actions/dashboard/conversations', () => ({ listMentionCandidates: vi.fn() }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children }: { children: unknown }) => children }));

import { TaskChatMessageBody } from './TaskChatMessageBody';

const SENT_AT = new Date('2026-12-28T10:00:00.000Z');
const MINUTE = 60_000;
const own = {
    id: 'm-1',
    taskId: 't-1',
    authorType: 'user',
    authorId: 'u-omar',
    body: 'See https://example.com/old',
    createdAt: SENT_AT.toISOString(),
} as TaskChatMessage;

const field = () => screen.getByTestId('task-chat-edit-field');

function show(message: TaskChatMessage) {
    const onEdited = vi.fn();
    render(<TaskChatMessageBody message={message} meId="u-omar" onEdited={onEdited} />);
    return onEdited;
}

function startEditing(text: string) {
    fireEvent.click(screen.getByTestId('task-chat-edit'));
    fireEvent.change(field(), { target: { value: text } });
}

async function save() {
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'save' }));
    });
}

describe('TaskChatMessageBody', () => {
    beforeEach(() => {
        editTaskChatAction.mockReset();
        vi.useFakeTimers();
        vi.setSystemTime(SENT_AT.getTime() + MINUTE);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('saves a corrected message and hands it to the page', async () => {
        const edited = { ...own, body: 'See https://example.com/new' };
        editTaskChatAction.mockResolvedValue({ ok: true, edited });
        const onEdited = show(own);
        startEditing(' See https://example.com/new ');
        await save();

        expect(editTaskChatAction).toHaveBeenCalledWith('m-1', 'See https://example.com/new');
        expect(onEdited).toHaveBeenCalledWith(edited);
        expect(screen.getByTestId('task-chat-edit')).toHaveFocus();
    });

    it.each([
        ['another person', { authorId: 'u-lena' }],
        ['an Agent', { authorType: 'agent' as const }],
        ['the platform', { messageKey: 'deliveryPosts.live' }],
    ])('offers no change of a message of %s', (_who, difference) => {
        show({ ...own, ...difference });
        expect(screen.queryByTestId('task-chat-edit')).toBeNull();
    });

    it('takes the control away when the 5 minutes are over', () => {
        show(own);
        act(() => void vi.advanceTimersByTime(3 * MINUTE));
        expect(screen.getByTestId('task-chat-edit')).toBeInTheDocument();
        act(() => void vi.advanceTimersByTime(MINUTE + 100));
        expect(screen.queryByTestId('task-chat-edit')).toBeNull();
    });

    it('keeps a text that is still being typed when the time ends, and says what to do', () => {
        show(own);
        startEditing('See the new page');
        act(() => void vi.advanceTimersByTime(4 * MINUTE + 100));
        expect(field()).toHaveValue('See the new page');
        expect(screen.getByRole('alert')).toHaveTextContent('timeOver');
    });

    it('still says what to do when a text is saved after the time', async () => {
        const message = 'Edit window has expired (5 minutes).';
        editTaskChatAction.mockResolvedValue({ ok: false, message });
        show(own);
        startEditing('See the new page');
        act(() => void vi.advanceTimersByTime(4 * MINUTE + 100));
        await save();

        expect(screen.getByRole('alert')).toHaveTextContent('timeOver');
        expect(field()).toHaveValue('See the new page');
    });

    it("shows the API's reason and keeps the typed text when it refuses", async () => {
        const message = 'Edit window has expired (5 minutes).';
        editTaskChatAction.mockResolvedValue({ ok: false, message });
        const onEdited = show(own);
        startEditing('See the new page');
        await save();

        expect(screen.getByRole('alert')).toHaveTextContent(message);
        expect(field()).toHaveValue('See the new page');
        expect(onEdited).not.toHaveBeenCalled();
    });

    it('sends nothing for a message left as it was or emptied', async () => {
        show(own);
        startEditing('  ');
        expect(screen.getByRole('button', { name: 'save' })).toBeDisabled();
        fireEvent.change(field(), { target: { value: own.body } });
        await save();
        expect(editTaskChatAction).not.toHaveBeenCalled();
        expect(screen.getByText(own.body)).toBeInTheDocument();
    });
});
