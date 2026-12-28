import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const mocks = vi.hoisted(() => ({
    refresh: vi.fn(),
    search: vi.fn(),
    assign: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ refresh: mocks.refresh }),
}));
vi.mock('@/app/actions/agent-tasks', () => ({
    searchOpenTasksAction: mocks.search,
    assignTaskToAgentAction: mocks.assign,
}));

import { AssignTaskButton } from './AssignTaskButton';

const PRICING = { id: 'task-1', slug: 'TSK-1', title: 'Ship the pricing page', status: 'todo' };

async function openDialog(isPaused = false) {
    const agent = { id: 'agent-1', name: 'Researcher', isPaused };
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <AssignTaskButton agent={agent} />
        </NextIntlClientProvider>,
    );
    await press('Assign Task');
    await screen.findByRole('searchbox');
}

async function press(name: string) {
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name }));
    });
}

function type(text: string) {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } });
}

describe('Assign Task', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.search.mockResolvedValue({ ok: true, tasks: [PRICING], hasMore: false });
    });

    it('gives an open Task to the Agent and links to it', async () => {
        mocks.assign.mockResolvedValue({ ok: true, task: PRICING, start: 'started' });
        await openDialog();
        const option = await screen.findByRole('radio', { name: /Ship the pricing page/ });
        expect(screen.getByRole('button', { name: 'Assign and start' })).toBeDisabled();

        fireEvent.click(option);
        await press('Assign and start');

        expect(mocks.assign).toHaveBeenCalledWith('agent-1', { taskId: 'task-1' });
        expect(screen.getByRole('status')).toHaveTextContent(
            'Researcher has this Task and starts on it now.',
        );
        expect(screen.getByRole('link', { name: 'Open Task' })).toHaveAttribute(
            'href',
            '/tasks/task-1',
        );
        expect(mocks.refresh).toHaveBeenCalledTimes(1);
    });

    it('creates a Task from the typed title once, also when giving it fails first', async () => {
        const created = { ...PRICING, id: 'task-9', title: 'Compare three hosts' };
        mocks.search.mockResolvedValue({ ok: true, tasks: [], hasMore: false });
        mocks.assign.mockResolvedValueOnce({ ok: false, reason: 'createdNotAssigned', created });
        mocks.assign.mockResolvedValueOnce({ ok: true, task: created, start: 'notStarted' });
        await openDialog();
        type('Compare three hosts');
        fireEvent.click(screen.getByRole('radio', { name: 'New Task: Compare three hosts' }));

        await press('Assign and start');
        expect(mocks.assign).toHaveBeenLastCalledWith('agent-1', { title: 'Compare three hosts' });
        expect(screen.getByRole('alert')).toHaveTextContent('The Task was created');

        await press('Assign and start');
        expect(mocks.assign).toHaveBeenLastCalledWith('agent-1', { taskId: 'task-9' });
        expect(screen.getByRole('status')).toHaveTextContent('its run could not be started');
    });

    it('says that a Task for a paused Agent waits', async () => {
        await openDialog(true);

        expect(screen.getByText(/the Task waits until you resume it/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Assign' })).toBeInTheDocument();
    });

    it.each([[[PRICING]], [[]]])(
        'says that a search finds the open Tasks the list has no place for',
        async (tasks) => {
            mocks.search.mockResolvedValue({ ok: true, tasks, hasMore: true });
            await openDialog();

            expect(await screen.findByText(/more open Tasks than are listed/)).toBeInTheDocument();
            expect(screen.queryByText(/You have no open Tasks/)).toBeNull();
        },
    );

    it('offers to read the Tasks again after a failure', async () => {
        mocks.search.mockResolvedValueOnce({ ok: false });
        await openDialog();
        expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');

        await press('Try again');

        expect(await screen.findByRole('radio', { name: /Ship the pricing/ })).toBeInTheDocument();
    });
});
