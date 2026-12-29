import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@/lib/api/tasks';

const saveTaskDetailsAction = vi.fn();
vi.mock('@/app/actions/tasks', () => ({
    saveTaskDetailsAction: (...args: unknown[]) => saveTaskDetailsAction(...args),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children }: { children: unknown }) => children }));

import { TaskTitleEditor } from './TaskTitleEditor';

const task = { id: 't-1', title: 'Fix the hedaer' } as Task;

function openEditor(onSaved?: () => void) {
    render(<TaskTitleEditor task={task} canEdit onSaved={onSaved} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fix the hedaer' }));
    return screen.getByRole('textbox', { name: 'titleField' });
}

async function press(field: HTMLElement, key: string) {
    await act(async () => {
        fireEvent.keyDown(field, { key });
    });
}

describe('TaskTitleEditor', () => {
    beforeEach(() => {
        saveTaskDetailsAction.mockReset();
    });

    it('saves the corrected title with Enter and shows it', async () => {
        const saved = { ...task, title: 'Fix the header' };
        saveTaskDetailsAction.mockResolvedValue({ ok: true, task: saved });
        const onSaved = vi.fn();
        const field = openEditor(onSaved);

        fireEvent.change(field, { target: { value: '  Fix the\nheader ' } });
        await press(field, 'Enter');

        expect(saveTaskDetailsAction).toHaveBeenCalledWith('t-1', { title: 'Fix the header' });
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Fix the header');
        expect(screen.getByRole('button', { name: 'Fix the header' })).toHaveFocus();
        expect(onSaved).toHaveBeenCalledTimes(1);
    });

    it('keeps the old title with Escape', async () => {
        const field = openEditor();
        fireEvent.change(field, { target: { value: 'Something else' } });
        await press(field, 'Escape');

        expect(saveTaskDetailsAction).not.toHaveBeenCalled();
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Fix the hedaer');
    });

    it('does not send an empty title', async () => {
        const field = openEditor();
        fireEvent.change(field, { target: { value: '   ' } });
        await press(field, 'Enter');

        expect(saveTaskDetailsAction).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent('titleEmpty');
    });

    it("shows the API's reason and keeps what was typed when the title is refused", async () => {
        saveTaskDetailsAction.mockResolvedValue({ ok: false, message: 'Task t-1 not found.' });
        const field = openEditor();
        fireEvent.change(field, { target: { value: 'Fix the header' } });
        await press(field, 'Enter');

        expect(screen.getByRole('alert')).toHaveTextContent('Task t-1 not found.');
        expect(field).toHaveValue('Fix the header');

        await press(field, 'Escape');
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Fix the hedaer');
    });

    it('sends the title once when Enter is pressed twice', async () => {
        let answer: (value: unknown) => void = () => undefined;
        saveTaskDetailsAction.mockReturnValue(new Promise((resolve) => (answer = resolve)));
        const field = openEditor();
        fireEvent.change(field, { target: { value: 'Fix the header' } });
        await press(field, 'Enter');
        await press(field, 'Enter');
        expect(saveTaskDetailsAction).toHaveBeenCalledTimes(1);
        await act(async () => answer({ ok: false, message: '' }));
        expect(screen.getByRole('alert')).toHaveTextContent('saveFailed');
    });

    it('is plain text for somebody who may only read the Task', () => {
        render(<TaskTitleEditor task={task} canEdit={false} />);
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Fix the hedaer');
        expect(screen.queryByRole('button')).toBeNull();
    });
});
