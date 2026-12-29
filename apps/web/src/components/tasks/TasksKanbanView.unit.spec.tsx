import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import { runTaskAction } from '@/app/actions/tasks';
import type { Task, TaskStatus } from '@/lib/api/tasks';
import { lostConnection, noAnswerToChange } from '@/lib/__tests__/lost-connection';
import { TasksKanbanView, type TasksKanbanViewProps } from './TasksKanbanView';

/**
 * The Task board, rendered through the REAL English catalogue, so every
 * string it shows is proven to resolve — a missing key would render the raw
 * key path and fail these assertions.
 */

const transitionTaskBoardAction = vi.fn();
const listTaskRunCandidatesAction = vi.fn();
const runTasksBatchAction = vi.fn();
const toastError = vi.fn();
const toastInfo = vi.fn();
const cancelTaskAction = vi.fn();
const stopTaskRunsAction = vi.fn();

vi.mock('@/app/actions/tasks', () => ({
    cancelTaskAction: (...args: unknown[]) => cancelTaskAction(...args),
    stopTaskRunsAction: (...args: unknown[]) => stopTaskRunsAction(...args),
    transitionTaskBoardAction: (...args: unknown[]) => transitionTaskBoardAction(...args),
    listTaskRunCandidatesAction: (...args: unknown[]) => listTaskRunCandidatesAction(...args),
    runTasksBatchAction: (...args: unknown[]) => runTasksBatchAction(...args),
    listTasksWithRunsAction: vi.fn().mockResolvedValue([]),
    runTaskAction: vi.fn(),
    getTaskDiffAction: vi.fn(),
}));

vi.mock('sonner', () => ({
    toast: {
        error: (...args: unknown[]) => toastError(...args),
        info: (...args: unknown[]) => toastInfo(...args),
        success: vi.fn(),
    },
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) =>
        React.createElement('a', { href, ...rest }, children),
    useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

let seq = 0;
function task(overrides: Partial<Task> = {}): Task {
    seq += 1;
    return {
        id: `task-${seq}`,
        slug: `T-${seq}`,
        title: `Task ${seq}`,
        status: 'todo',
        priority: 'p3',
        labels: null,
        updatedAt: '2026-09-09T12:00:00.000Z',
        branchRef: null,
        prNumber: null,
        run: null,
        ...overrides,
    } as Task;
}

function renderBoard(props: TasksKanbanViewProps) {
    return render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <TasksKanbanView {...props} />
        </NextIntlClientProvider>,
    );
}

const column = (status: TaskStatus) =>
    screen
        .getAllByTestId('task-board-column')
        .find((element) => element.getAttribute('data-status') === status)!;

const countOf = (status: TaskStatus) =>
    within(column(status)).getByTestId('task-board-column-count').textContent;

const cardsIn = (status: TaskStatus) => within(column(status)).queryAllByTestId('task-kanban-card');

const openMoveMenu = (card: HTMLElement) =>
    fireEvent.click(within(card).getByRole('button', { name: 'Move →' }));

describe('TasksKanbanView', () => {
    beforeEach(() => {
        transitionTaskBoardAction.mockReset();
        cancelTaskAction.mockReset();
        stopTaskRunsAction.mockReset();
        toastInfo.mockReset();
        listTaskRunCandidatesAction.mockReset().mockResolvedValue([{ source: 'task' }]);
        runTasksBatchAction.mockReset();
        toastError.mockReset();
    });

    it('says that the runs may have started when "Run all" gets no answer', async () => {
        runTasksBatchAction.mockRejectedValue(lostConnection());
        renderBoard({ tasks: [task()] });
        const runAll = within(column('todo')).getByRole('button', { name: 'Run all' });
        fireEvent.click(runAll);

        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith(
                noAnswerToChange,
                expect.objectContaining({ description: 'It may have started all the same.' }),
            ),
        );
        expect(runTasksBatchAction).toHaveBeenCalledTimes(1);
    });

    it('offers to stop the run that goes on when a card is moved to Cancelled', async () => {
        const moved = task();
        const nora = { id: 'run-1', agentId: 'agent-1', agentName: 'Nora' };
        cancelTaskAction.mockResolvedValue({
            ok: true,
            task: { ...moved, status: 'cancelled' },
            runs: { stopped: 0, working: [nora] },
        });
        stopTaskRunsAction.mockResolvedValue([]);
        renderBoard({ tasks: [moved] });
        openMoveMenu(cardsIn('todo')[0]);
        fireEvent.click(screen.getByRole('menuitem', { name: 'Cancelled' }));

        await waitFor(() =>
            expect(toastInfo).toHaveBeenCalledWith('Nora is still working on it.', {
                action: { label: 'Stop the run', onClick: expect.any(Function) },
            }),
        );
        expect(cancelTaskAction).toHaveBeenCalledWith(moved.id, 'waiting');
        expect(transitionTaskBoardAction).not.toHaveBeenCalled();

        toastInfo.mock.calls[0][1].action.onClick();
        expect(stopTaskRunsAction).toHaveBeenCalledWith([nora]);
    });

    describe('with server totals', () => {
        it('shows each column’s true total, not the number of cards it holds', () => {
            renderBoard({
                tasks: [task(), task()],
                totals: { todo: 140, backlog: 3 },
                loadColumn: vi.fn(),
                terminalWindowDays: 7,
            });

            expect(countOf('todo')).toBe('140');
            expect(cardsIn('todo')).toHaveLength(2);
            expect(countOf('backlog')).toBe('3');
            expect(countOf('blocked')).toBe('0');
            expect(
                within(column('todo')).getByTestId('task-board-column-showing').textContent,
            ).toBe('Showing 2 of 140');
            // The column announces its name and its live total.
            expect(column('todo').getAttribute('aria-label')).toBe('To do, 140 Tasks');
        });

        it('names the seven columns from the translated status catalogue', () => {
            renderBoard({ tasks: [], totals: {}, loadColumn: vi.fn() });
            const names = screen
                .getAllByTestId('task-board-column')
                .map((element) => element.getAttribute('aria-label'));
            expect(names).toEqual([
                'Backlog, 0 Tasks',
                'To do, 0 Tasks',
                'In progress, 0 Tasks',
                'In review, 0 Tasks',
                'Blocked, 0 Tasks',
                'Done, 0 Tasks',
                'Cancelled, 0 Tasks',
            ]);
        });

        it('pages ONE column: show more appends to it and leaves every other column alone', async () => {
            const more = [task({ title: 'Page two A' }), task({ title: 'Page two B' })];
            const loadColumn = vi.fn().mockResolvedValue({ total: 4, cards: more });
            renderBoard({
                tasks: [
                    task({ title: 'First A' }),
                    task({ title: 'First B' }),
                    task({ status: 'blocked', title: 'Blocked one' }),
                ],
                totals: { todo: 4, blocked: 9 },
                pageSize: 2,
                loadColumn,
            });

            const button = within(column('todo')).getByTestId('task-board-show-more');
            expect(button.textContent).toContain('Show 2 more');
            fireEvent.click(button);

            await waitFor(() => expect(cardsIn('todo')).toHaveLength(4));
            expect(loadColumn).toHaveBeenCalledTimes(1);
            expect(loadColumn).toHaveBeenCalledWith('todo', 2);
            expect(countOf('todo')).toBe('4');
            expect(within(column('todo')).queryByTestId('task-board-show-more')).toBeNull();
            // Untouched neighbour.
            expect(cardsIn('blocked')).toHaveLength(1);
            expect(countOf('blocked')).toBe('9');
        });

        it('slots a paged-in Urgent card ahead of the cards already shown', async () => {
            const loadColumn = vi.fn().mockResolvedValue({
                total: 3,
                cards: [task({ title: 'Late urgent', priority: 'p0' })],
            });
            renderBoard({
                tasks: [task({ title: 'Normal A' }), task({ title: 'Normal B' })],
                totals: { todo: 3 },
                pageSize: 2,
                loadColumn,
            });
            fireEvent.click(within(column('todo')).getByTestId('task-board-show-more'));
            await waitFor(() => expect(cardsIn('todo')).toHaveLength(3));
            expect(within(cardsIn('todo')[0]).getByText('Late urgent')).toBeTruthy();
        });

        it('says so when a column page fails, without losing the cards already shown', async () => {
            renderBoard({
                tasks: [task()],
                totals: { todo: 60 },
                loadColumn: vi.fn().mockResolvedValue(null),
            });
            fireEvent.click(within(column('todo')).getByTestId('task-board-show-more'));
            expect(
                await within(column('todo')).findByText("Couldn't load more. Try again."),
            ).toBeTruthy();
            expect(cardsIn('todo')).toHaveLength(1);
        });

        it('shows a failed column’s error panel while the rest of the board renders', () => {
            renderBoard({
                tasks: [task({ title: 'Still here' })],
                totals: { todo: 1 },
                failedStatuses: ['blocked'],
                loadColumn: vi.fn(),
            });
            expect(
                within(column('blocked')).getByTestId('task-board-column-error').textContent,
            ).toContain("Couldn't load this column.");
            expect(within(column('todo')).getByText('Still here')).toBeTruthy();
        });

        it('states the terminal window on Done and Cancelled, including when they are empty', () => {
            renderBoard({ tasks: [], totals: {}, terminalWindowDays: 7, loadColumn: vi.fn() });
            expect(within(column('done')).getByText('Last 7 days')).toBeTruthy();
            expect(
                within(column('done')).getByText('Nothing finished in the last 7 days.'),
            ).toBeTruthy();
            expect(
                within(column('cancelled')).getByText('Nothing cancelled in the last 7 days.'),
            ).toBeTruthy();
            expect(within(column('in_progress')).getByText('Nothing running.')).toBeTruthy();
        });

        it('says "All time" on Done and Cancelled under the all-time window, and claims no day count', () => {
            renderBoard({ tasks: [], totals: {}, terminalWindowDays: 'all', loadColumn: vi.fn() });
            expect(within(column('done')).getByTestId('task-board-column-window').textContent).toBe(
                'All time',
            );
            expect(
                within(column('cancelled')).getByTestId('task-board-column-window').textContent,
            ).toBe('All time');
            expect(within(column('done')).getByText('Nothing finished.')).toBeTruthy();
            expect(within(column('cancelled')).getByText('Nothing cancelled.')).toBeTruthy();
            expect(within(column('done')).queryByText(/Last \d+ days/)).toBeNull();
            // Only the terminal columns state a window.
            expect(within(column('todo')).queryByTestId('task-board-column-window')).toBeNull();
        });

        it.each([
            [30, 'Last 30 days'],
            [90, 'Last 90 days'],
        ])('states a %s-day window in the header it was chosen for', (days, text) => {
            renderBoard({ tasks: [], totals: {}, terminalWindowDays: days, loadColumn: vi.fn() });
            expect(within(column('done')).getByTestId('task-board-column-window').textContent).toBe(
                text,
            );
        });

        it("slots a paged-in card by recency under sort 'updated', not by priority", async () => {
            const loadColumn = vi.fn().mockResolvedValue({
                total: 3,
                cards: [
                    task({
                        title: 'Late urgent',
                        priority: 'p0',
                        updatedAt: '2026-08-01T12:00:00.000Z',
                    }),
                ],
            });
            renderBoard({
                tasks: [
                    task({ title: 'Newest', updatedAt: '2026-09-09T12:00:00.000Z' }),
                    task({ title: 'Older', updatedAt: '2026-09-05T12:00:00.000Z' }),
                ],
                totals: { todo: 3 },
                pageSize: 2,
                sort: 'updated',
                loadColumn,
            });
            fireEvent.click(within(column('todo')).getByTestId('task-board-show-more'));
            await waitFor(() => expect(cardsIn('todo')).toHaveLength(3));
            expect(
                cardsIn('todo').map((card) => within(card).getAllByRole('link')[1].textContent),
            ).toEqual(['Newest', 'Older', 'Late urgent']);
        });

        it('moves a total with an optimistic move, and back when the server refuses it', async () => {
            let settle: (value: unknown) => void = () => undefined;
            transitionTaskBoardAction.mockImplementation(
                () => new Promise((resolve) => (settle = resolve)),
            );
            const movable = task({ title: 'Movable' });
            renderBoard({ tasks: [movable], totals: { todo: 5, blocked: 2 }, loadColumn: vi.fn() });

            const card = cardsIn('todo')[0];
            openMoveMenu(card);
            fireEvent.click(screen.getByRole('menuitem', { name: 'Blocked' }));

            await waitFor(() => expect(countOf('blocked')).toBe('3'));
            expect(countOf('todo')).toBe('4');

            await act(async () => {
                settle({
                    ok: false,
                    code: 'CONFLICT',
                    message: 'Task cannot transition to blocked — has 2 open blocker(s).',
                });
            });

            await waitFor(() => expect(countOf('todo')).toBe('5'));
            expect(countOf('blocked')).toBe('2');
            expect(within(cardsIn('todo')[0]).getByRole('alert').textContent).toBe(
                'Task cannot transition to blocked — has 2 open blocker(s).',
            );
        });

        it('shows the translated text of a refusal the server gave a code', async () => {
            transitionTaskBoardAction.mockResolvedValue({
                ok: false,
                code: 'TASK_BLOCKERS_OPEN',
                message: 'Task cannot transition to in_progress — has 2 open blocker(s).',
            });
            renderBoard({ tasks: [task({ title: 'Blocked by two' })], loadColumn: vi.fn() });

            const card = cardsIn('todo')[0];
            openMoveMenu(card);
            fireEvent.click(screen.getByRole('menuitem', { name: 'In progress' }));

            await waitFor(() =>
                expect(within(cardsIn('todo')[0]).getByRole('alert').textContent).toBe(
                    'This Task still has open blockers. Finish or remove them, then move it again.',
                ),
            );
            expect(screen.queryByRole('menu')).toBeNull();
        });

        const moveCard = (status: TaskStatus, title: string, to: string) => {
            const card = cardsIn(status).find((element) => within(element).queryByText(title))!;
            openMoveMenu(card);
            fireEvent.click(screen.getByRole('menuitem', { name: to }));
        };

        it('reads the next page from the server’s position, not from the cards shown, after a card is moved in', async () => {
            const moved = task({ status: 'backlog', title: 'Moved in' });
            transitionTaskBoardAction.mockResolvedValue({
                ok: true,
                // The move stamps the Task: under priority order it now sits
                // after both To do cards read so far, beyond the first page.
                task: { ...moved, status: 'todo', updatedAt: '2026-09-10T12:00:00.000Z' },
            });
            const loadColumn = vi.fn().mockResolvedValue({
                total: 6,
                cards: [task({ title: 'Todo C' }), task({ title: 'Todo D' })],
            });
            renderBoard({
                tasks: [task({ title: 'Todo A' }), task({ title: 'Todo B' }), moved],
                totals: { todo: 5, backlog: 1 },
                pageSize: 2,
                loadColumn,
            });

            moveCard('backlog', 'Moved in', 'To do');
            await waitFor(() => expect(transitionTaskBoardAction).toHaveBeenCalledTimes(1));
            await waitFor(() => expect(countOf('todo')).toBe('6'));
            expect(cardsIn('todo')).toHaveLength(3);

            fireEvent.click(within(column('todo')).getByTestId('task-board-show-more'));
            await waitFor(() => expect(cardsIn('todo')).toHaveLength(5));
            // Offset 3 (the cards shown) would have skipped the server's row 2.
            expect(loadColumn).toHaveBeenCalledWith('todo', 2);
            expect(within(column('todo')).getByText('Todo C')).toBeTruthy();
        });

        it('holds a column page until a move still landing has settled, then reads past it', async () => {
            let settle: (value: unknown) => void = () => undefined;
            transitionTaskBoardAction.mockImplementation(
                () => new Promise((resolve) => (settle = resolve)),
            );
            const moved = task({ status: 'backlog', title: 'Moved in' });
            const loadColumn = vi.fn().mockResolvedValue({ total: 6, cards: [] });
            renderBoard({
                tasks: [task({ title: 'Todo A' }), task({ title: 'Todo B' }), moved],
                totals: { todo: 5, backlog: 1 },
                pageSize: 2,
                sort: 'updated',
                loadColumn,
            });

            moveCard('backlog', 'Moved in', 'To do');
            await waitFor(() => expect(cardsIn('todo')).toHaveLength(3));
            fireEvent.click(within(column('todo')).getByTestId('task-board-show-more'));
            await act(async () => undefined);
            expect(loadColumn).not.toHaveBeenCalled();

            await act(async () => {
                // Newest update: under 'updated' it is the column's first row,
                // inside the rows already read.
                settle({
                    ok: true,
                    task: { ...moved, status: 'todo', updatedAt: '2026-09-10T12:00:00.000Z' },
                });
            });
            await waitFor(() => expect(loadColumn).toHaveBeenCalledTimes(1));
            expect(loadColumn).toHaveBeenCalledWith('todo', 3);
        });

        it('reads a column from one row earlier after a card read from it is moved out', async () => {
            const leaving = task({ title: 'Leaving' });
            transitionTaskBoardAction.mockResolvedValue({
                ok: true,
                task: { ...leaving, status: 'blocked', updatedAt: '2026-09-10T12:00:00.000Z' },
            });
            const loadColumn = vi.fn().mockResolvedValue({ total: 4, cards: [] });
            renderBoard({
                tasks: [leaving, task({ title: 'Staying A' }), task({ title: 'Staying B' })],
                totals: { todo: 5 },
                pageSize: 3,
                loadColumn,
            });

            moveCard('todo', 'Leaving', 'Blocked');
            await waitFor(() => expect(transitionTaskBoardAction).toHaveBeenCalledTimes(1));
            await waitFor(() => expect(cardsIn('blocked')).toHaveLength(1));
            await act(async () => undefined);

            fireEvent.click(within(column('todo')).getByTestId('task-board-show-more'));
            await waitFor(() => expect(loadColumn).toHaveBeenCalledTimes(1));
            expect(loadColumn).toHaveBeenCalledWith('todo', 2);
        });
    });

    describe('handed a plain list (scoped Task lists)', () => {
        it('counts each column from the cards it holds and reveals more locally', async () => {
            const loadColumn = undefined;
            const many = Array.from({ length: 20 }, (_, index) => task({ title: `Row ${index}` }));
            renderBoard({ tasks: many, loadColumn });

            expect(countOf('todo')).toBe('20');
            expect(cardsIn('todo')).toHaveLength(15);
            expect(within(column('todo')).queryByTestId('task-board-column-showing')).toBeNull();
            fireEvent.click(within(column('todo')).getByTestId('task-board-show-more'));
            await waitFor(() => expect(cardsIn('todo')).toHaveLength(20));
        });

        it('orders each column Urgent first, then the oldest update first', () => {
            renderBoard({
                tasks: [
                    task({
                        title: 'Fresh normal',
                        priority: 'p3',
                        updatedAt: '2026-09-09T12:00:00.000Z',
                    }),
                    task({
                        title: 'Old urgent',
                        priority: 'p0',
                        updatedAt: '2026-08-01T12:00:00.000Z',
                    }),
                    task({
                        title: 'Old normal',
                        priority: 'p3',
                        updatedAt: '2026-09-01T12:00:00.000Z',
                    }),
                    task({ title: 'Low', priority: 'p4', updatedAt: '2026-07-01T12:00:00.000Z' }),
                    task({ title: 'High', priority: 'p1', updatedAt: '2026-09-09T13:00:00.000Z' }),
                ],
            });
            expect(
                cardsIn('todo').map((card) => within(card).getAllByRole('link')[1].textContent),
            ).toEqual(['Old urgent', 'High', 'Old normal', 'Fresh normal', 'Low']);
        });

        it("orders each column most recently updated first with sort 'updated'", () => {
            renderBoard({
                sort: 'updated',
                tasks: [
                    task({
                        title: 'Old urgent',
                        priority: 'p0',
                        updatedAt: '2026-08-01T12:00:00.000Z',
                    }),
                    task({
                        title: 'Fresh normal',
                        priority: 'p3',
                        updatedAt: '2026-09-09T12:00:00.000Z',
                    }),
                    task({ title: 'Low', priority: 'p4', updatedAt: '2026-07-01T12:00:00.000Z' }),
                    task({ title: 'High', priority: 'p1', updatedAt: '2026-09-09T13:00:00.000Z' }),
                ],
            });
            expect(
                cardsIn('todo').map((card) => within(card).getAllByRole('link')[1].textContent),
            ).toEqual(['High', 'Fresh normal', 'Old urgent', 'Low']);
        });

        it('re-orders the cards it holds when the sort changes, without a read', () => {
            const tasks = [
                task({
                    title: 'Old urgent',
                    priority: 'p0',
                    updatedAt: '2026-08-01T12:00:00.000Z',
                }),
                task({ title: 'Fresh low', priority: 'p4', updatedAt: '2026-09-09T12:00:00.000Z' }),
            ];
            const titles = () =>
                cardsIn('todo').map((card) => within(card).getAllByRole('link')[1].textContent);
            const view = renderBoard({ tasks, sort: 'updated' });
            expect(titles()).toEqual(['Fresh low', 'Old urgent']);
            view.rerender(
                <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                    <TasksKanbanView tasks={tasks} sort="priority" />
                </NextIntlClientProvider>,
            );
            expect(titles()).toEqual(['Old urgent', 'Fresh low']);
        });

        it('describes the active order in the column header tooltip', () => {
            const header = () => within(column('todo')).getByTestId('task-board-column-header');
            const view = renderBoard({ tasks: [], sort: 'updated' });
            expect(header().getAttribute('title')).toBe('Most recently updated first.');
            view.rerender(
                <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                    <TasksKanbanView tasks={[]} />
                </NextIntlClientProvider>,
            );
            expect(header().getAttribute('title')).toBe('Urgent first, then oldest first.');
        });

        it('does not claim a time window for an unwindowed Done column', () => {
            renderBoard({ tasks: [] });
            expect(within(column('done')).getByText('Nothing finished.')).toBeTruthy();
            expect(within(column('done')).queryByText(/Last \d+ days/)).toBeNull();
        });
    });

    it('gives the name of a column its room before the label of its run button', () => {
        renderBoard({ tasks: [task()], totals: { todo: 1 }, loadColumn: vi.fn() });

        const name = within(column('todo')).getByTestId('task-board-column-name');
        const runAll = within(column('todo')).getByRole('button', { name: 'Run all' });

        expect(name).toHaveTextContent('To do');
        expect(name).toHaveClass('min-w-0', 'grow');
        expect(name).not.toHaveClass('flex-1');
        expect(runAll).toHaveClass('min-w-3', 'shrink-[9999]');
        expect(within(runAll).getByText('Run all')).toHaveClass('truncate');
    });

    it('offers only the legal moves, labelled from the status catalogue', () => {
        renderBoard({ tasks: [task({ status: 'backlog' })] });
        const card = cardsIn('backlog')[0];
        openMoveMenu(card);
        const targets = screen.getAllByRole('menuitem').map((target) => target.textContent);
        expect(targets).toEqual(['To do', 'Cancelled']);
    });

    it('opens the moves outside the scrolling column, on a solid background', () => {
        renderBoard({ tasks: [task({ status: 'backlog' })] });
        openMoveMenu(cardsIn('backlog')[0]);

        const menu = screen.getByRole('menu');
        expect(column('backlog')).not.toContainElement(menu);
        expect(menu).toHaveClass('bg-surface', 'dark:bg-surface-dark');
    });

    it('does not start the Agent when a letter is typed in the open menu', async () => {
        vi.mocked(runTaskAction).mockResolvedValue({
            ok: false,
            code: 'RUN_FAILED',
            message: 'No Agent is free.',
        });
        renderBoard({ tasks: [task({ status: 'backlog' })] });
        const card = cardsIn('backlog')[0];
        openMoveMenu(card);

        fireEvent.keyDown(screen.getByRole('menu'), { key: 'r' });
        expect(runTaskAction).not.toHaveBeenCalled();

        fireEvent.keyDown(card, { key: 'r' });
        expect(await within(card).findByText('No Agent is free.')).toBeInTheDocument();
    });

    // EW-P1-6 — a cancelled Task re-opens into the backlog or todo, nowhere else.
    it('offers only the re-open moves on a cancelled card', () => {
        renderBoard({ tasks: [task({ status: 'cancelled' })] });
        const card = cardsIn('cancelled')[0];
        openMoveMenu(card);
        const targets = screen.getAllByRole('menuitem').map((target) => target.textContent);
        expect(targets).toEqual(['Backlog', 'To do']);
    });

    it('shows the server’s reason when a move is refused, and a plain fallback when it gave none', async () => {
        cancelTaskAction.mockResolvedValueOnce({
            ok: false,
            code: 'BAD_REQUEST',
            message: '',
        });
        renderBoard({ tasks: [task({ status: 'todo' })] });
        const card = cardsIn('todo')[0];
        openMoveMenu(card);
        fireEvent.click(screen.getByRole('menuitem', { name: 'Cancelled' }));

        await waitFor(() => expect(cardsIn('todo')).toHaveLength(1));
        expect(within(cardsIn('todo')[0]).getByRole('alert').textContent).toBe(
            "Couldn't move this Task.",
        );
    });

    it('moves the date to a second line when the words of the language are too long for one', () => {
        renderBoard({ tasks: [task()] });
        const dateLine = screen.getByText('Sep 9').parentElement;
        expect(dateLine).toHaveClass('ms-auto', 'flex-wrap');
        expect(dateLine).not.toHaveClass('shrink-0');
        expect(dateLine?.parentElement).toHaveClass('flex-wrap');
    });

    it('keeps the reason of a refused start inside the card', async () => {
        vi.mocked(runTaskAction).mockResolvedValueOnce({
            ok: false,
            code: 'RUN_FAILED',
            message: 'No job runtime is set up on this install.',
        });
        renderBoard({ tasks: [task()] });
        fireEvent.click(screen.getByTestId('task-run-button'));
        const reason = await screen.findByText('No job runtime is set up on this install.');
        // Across the card, below the line with the buttons, which has no room for a sentence.
        const place = reason.parentElement;
        expect(place?.parentElement).toBe(screen.getByTestId('task-kanban-card'));
        expect(place).not.toContainElement(screen.getByTestId('task-run-button'));
    });

    it('explains, once per drag, why a cancelled Task can only be dropped on Backlog or To do', () => {
        renderBoard({ tasks: [task({ status: 'cancelled' })] });
        const card = cardsIn('cancelled')[0];
        const dataTransfer = { setData: vi.fn(), getData: vi.fn(), effectAllowed: '' };
        fireEvent.dragStart(card, { dataTransfer });

        const dropZone = (status: TaskStatus) =>
            column(status).querySelector('.overflow-y-auto') as HTMLElement;
        // The re-open targets accept the card without a word (EW-P1-6)…
        fireEvent.dragOver(dropZone('todo'), { dataTransfer });
        fireEvent.dragOver(dropZone('backlog'), { dataTransfer });
        expect(toastError).not.toHaveBeenCalled();
        // …anything else is refused, and said once per drag.
        fireEvent.dragOver(dropZone('in_progress'), { dataTransfer });
        fireEvent.dragOver(dropZone('done'), { dataTransfer });

        expect(toastError).toHaveBeenCalledTimes(1);
        expect(toastError).toHaveBeenCalledWith(
            'A cancelled Task can only be reopened into Backlog or Todo.',
        );
    });

    it('gives the priority chip its translated name as a tooltip', () => {
        renderBoard({ tasks: [task({ priority: 'p0' })] });
        const chip = within(cardsIn('todo')[0]).getByText('p0');
        expect(chip.getAttribute('title')).toBe('Priority: Urgent');
    });

    describe('sub-tasks and recurring Tasks', () => {
        const parent = () =>
            task({ id: 'page', title: 'Launch page', subtasks: { done: 2, total: 6 } });

        it('shows how much of a Task is done, and opens the list of its sub-tasks', () => {
            renderBoard({ tasks: [parent(), task({ subtasks: null })] });
            const chips = screen.getAllByTestId('task-subtasks-chip');
            expect(chips).toHaveLength(1);
            expect(chips[0]).toHaveTextContent('2 of 6 done');
            expect(chips[0]).toHaveAttribute('href', '/tasks/page#sub-tasks');
        });

        it('names the parent on the card of a sub-task', () => {
            const named = { id: 'page', slug: 'T-1', title: 'Launch page' };
            renderBoard({ tasks: [task({ parentTaskId: 'page', parent: named })] });
            const chip = screen.getByTestId('task-parent-chip');
            expect(chip).toHaveTextContent('Sub-task of Launch page');
            expect(chip).toHaveAttribute('href', '/tasks/page');
        });

        it('counts a sub-task on its parent the moment it is done, and again when that is refused', async () => {
            let refuse: (value: unknown) => void = () => undefined;
            transitionTaskBoardAction.mockReturnValue(
                new Promise((resolve) => {
                    refuse = resolve;
                }),
            );
            const step = task({ status: 'in_review', parentTaskId: 'page' });
            renderBoard({ tasks: [parent(), step] });

            openMoveMenu(cardsIn('in_review')[0]);
            fireEvent.click(screen.getByRole('menuitem', { name: 'Done' }));
            await waitFor(() =>
                expect(screen.getByTestId('task-subtasks-chip')).toHaveTextContent('3 of 6 done'),
            );

            await act(async () => refuse({ ok: false }));
            expect(screen.getByTestId('task-subtasks-chip')).toHaveTextContent('2 of 6 done');
        });

        it('marks a recurring Task, which moves from its menu and not by a drag', () => {
            renderBoard({ tasks: [task({ isRecurring: true })] });
            const card = cardsIn('todo')[0];
            expect(within(card).getByTestId('task-recurring-chip')).toHaveTextContent('Recurring');
            expect(card).toHaveAttribute('draggable', 'false');
            expect(within(card).getByRole('button', { name: 'Move →' })).toBeTruthy();
        });
    });

    describe('what needs a person', () => {
        const run = {
            id: 'run-1',
            status: 'completed' as const,
            currentActivity: null,
            totalTokens: null,
            changedFilesCount: null,
            startedAt: null,
        };
        const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

        it('links a card to the decision that waits longest, and never calls its run completed', () => {
            renderBoard({
                tasks: [
                    task({
                        id: 'asked',
                        openDecisions: { count: 2, firstId: 'item-7' },
                        run: { ...run, awaitingInput: true },
                    }),
                ],
            });

            const chip = screen.getByTestId('task-waiting-chip');
            expect(chip).toHaveTextContent('Waiting for you (2)');
            expect(chip).toHaveAttribute('href', '/inbox?view=decisions&taskId=asked&id=item-7');
            expect(screen.getByTestId('task-run-chip')).toHaveTextContent('Waiting');
            expect(screen.queryByText('Completed')).toBeNull();
        });

        it('keeps the run chip as it was when nothing waits', () => {
            renderBoard({ tasks: [task({ openDecisions: null, run })] });
            expect(screen.queryByTestId('task-waiting-chip')).toBeNull();
            expect(screen.getByTestId('task-run-chip')).toHaveTextContent('Completed');
        });

        it('flags a Task in progress that nothing has moved for two days', () => {
            renderBoard({
                tasks: [
                    task({ title: 'Stopped', status: 'in_progress', updatedAt: daysAgo(3.5) }),
                    task({ title: 'Fresh', status: 'in_progress', updatedAt: daysAgo(1) }),
                    task({
                        title: 'Working',
                        status: 'in_progress',
                        updatedAt: daysAgo(4),
                        run: { ...run, status: 'running' },
                    }),
                ],
            });
            const flags = screen.getAllByTestId('task-stall-flag');
            expect(flags).toHaveLength(1);
            expect(flags[0]).toHaveTextContent('No movement for 3 days');
            expect(flags[0].closest('[data-testid="task-kanban-card"]')).toHaveTextContent(
                'Stopped',
            );
        });

        it('does not flag an old Task the moment it is moved into In progress', async () => {
            transitionTaskBoardAction.mockReturnValue(new Promise(() => undefined));
            renderBoard({ tasks: [task({ updatedAt: daysAgo(9) })] });
            openMoveMenu(cardsIn('todo')[0]);
            fireEvent.click(screen.getByRole('menuitem', { name: 'In progress' }));

            await waitFor(() => expect(cardsIn('in_progress')).toHaveLength(1));
            expect(screen.queryByTestId('task-stall-flag')).toBeNull();
        });
    });
});
