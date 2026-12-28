import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@/lib/api/tasks';

const saveTaskDetailsAction = vi.fn();
const changeTaskLabelsAction = vi.fn();
vi.mock('@/app/actions/tasks', () => ({
    saveTaskDetailsAction: (...args: unknown[]) => saveTaskDetailsAction(...args),
    changeTaskLabelsAction: (...args: unknown[]) => changeTaskLabelsAction(...args),
}));
vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: { label?: string }) =>
        [key, values?.label].filter(Boolean).join(' '),
}));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children }: { children: unknown }) => children }));

import { TaskLabelsField, TaskPriorityField } from './TaskPriorityLabelsEditor';

const task = { id: 't-1', priority: 'p3', labels: ['website'] } as Task;

beforeEach(() => {
    saveTaskDetailsAction.mockReset();
    changeTaskLabelsAction.mockReset();
});

async function pick(priority: string) {
    fireEvent.click(screen.getByTestId('task-detail-priority'));
    await act(async () => {
        fireEvent.click(screen.getByRole('option', { name: priority }));
    });
}

describe('TaskPriorityField', () => {
    it('saves the priority that was picked', async () => {
        saveTaskDetailsAction.mockResolvedValue({ ok: true, task: { ...task, priority: 'p0' } });
        render(<TaskPriorityField task={task} canEdit />);
        await pick('p0');
        expect(saveTaskDetailsAction).toHaveBeenCalledWith('t-1', { priority: 'p0' });
        expect(screen.getByTestId('task-detail-priority')).toHaveTextContent('p0');
    });

    it('brings the old priority back when the API refuses', async () => {
        saveTaskDetailsAction.mockResolvedValue({ ok: false, message: 'Task t-1 not found.' });
        render(<TaskPriorityField task={task} canEdit />);
        await pick('p0');
        expect(screen.getByRole('alert')).toHaveTextContent('Task t-1 not found.');
        expect(screen.getByTestId('task-detail-priority')).toHaveTextContent('p3');
    });

    it('is plain text for somebody who may only read the Task', () => {
        render(<TaskPriorityField task={task} canEdit={false} />);
        expect(screen.getByText('p3')).toBeInTheDocument();
        expect(screen.queryByRole('button')).toBeNull();
    });
});

describe('TaskLabelsField', () => {
    async function type(text: string) {
        const field = screen.getByRole('textbox', { name: 'addLabel' });
        fireEvent.change(field, { target: { value: text } });
        await act(async () => {
            fireEvent.keyDown(field, { key: 'Enter' });
        });
        return field;
    }

    it('adds the typed labels and empties the field', async () => {
        const labels = ['website', 'urgent', 'header'];
        changeTaskLabelsAction.mockResolvedValue({ ok: true, task: { ...task, labels } });
        render(<TaskLabelsField task={task} canEdit />);
        const field = await type('urgent, header');
        expect(changeTaskLabelsAction).toHaveBeenCalledWith('t-1', {
            add: ['urgent', 'header'],
            remove: [],
        });
        expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(labels);
        expect(field).toHaveValue('');
    });

    it('brings a removed label back when the API refuses', async () => {
        const reason = 'A fleet-run credential cannot remove "website".';
        changeTaskLabelsAction.mockResolvedValue({ ok: false, message: reason });
        render(<TaskLabelsField task={task} canEdit />);
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'removeLabel website' }));
        });
        expect(changeTaskLabelsAction).toHaveBeenCalledWith('t-1', {
            add: [],
            remove: ['website'],
        });
        expect(screen.getByRole('alert')).toHaveTextContent(reason);
        expect(screen.getByText('website')).toBeInTheDocument();
    });

    it('takes a pasted line of several labels whole and says when one of them is shortened', () => {
        render(<TaskLabelsField task={task} canEdit />);
        const field = screen.getByRole('textbox', { name: 'addLabel' });
        expect(field).not.toHaveAttribute('maxlength');

        fireEvent.change(field, { target: { value: `urgent, ${'x'.repeat(80)}` } });
        expect(screen.queryByText('labelsTooLong')).toBeNull();
        fireEvent.change(field, { target: { value: `urgent, ${'x'.repeat(81)}` } });
        expect(field).toHaveAccessibleDescription('labelsTooLong');
    });

    it('says that a label is there already and keeps the typed text', async () => {
        render(<TaskLabelsField task={task} canEdit />);
        const field = await type('Website');
        expect(changeTaskLabelsAction).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent('labelExists Website');
        expect(field).toHaveValue('Website');
    });

    it('is plain text for somebody who may only read the Task', () => {
        render(<TaskLabelsField task={task} canEdit={false} />);
        expect(screen.getByText('website')).toBeInTheDocument();
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(screen.queryByRole('button')).toBeNull();
    });
});
