import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { listTasksWithRunsAction } from '@/app/actions/tasks';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { Task, TaskBoardQuery, TaskBoardResult, TaskStatus } from '@/lib/api/tasks';
import { TasksList, type TasksListBoardData } from './TasksList';

/**
 * The Task list's board options — card order and how far back completed
 * Tasks go — rendered through the REAL English catalogue.
 *
 * What is pinned: both orders and all four windows are reachable; on the
 * `/tasks` board a choice is written to the URL (`?sort=`, `?done=`) so a
 * link reproduces it; on a scoped list the order is a local choice that
 * opens on "Recently updated", the order those lists have always shown.
 */

const replace = vi.fn();
let search = '';

vi.mock('next/navigation', () => ({
    usePathname: () => '/en/tasks',
    useSearchParams: () => new URLSearchParams(search),
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) =>
        React.createElement('a', { href, ...rest }, children),
    useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace }),
}));

vi.mock('@/app/actions/tasks', () => ({
    getTaskBoardColumnAction: vi.fn(),
    transitionTaskBoardAction: vi.fn(),
    listTaskRunCandidatesAction: vi.fn().mockResolvedValue([]),
    runTasksBatchAction: vi.fn(),
    listTasksWithRunsAction: vi.fn().mockResolvedValue([]),
    runTaskAction: vi.fn(),
    getTaskDiffAction: vi.fn(),
}));

vi.mock('./TaskScopeRowMenu', () => ({ TaskScopeRowMenu: () => null }));

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

const STATUSES: TaskStatus[] = [
    'backlog',
    'todo',
    'in_progress',
    'in_review',
    'blocked',
    'done',
    'cancelled',
];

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

function boardData(
    query: TaskBoardQuery,
    cards: Task[] = [],
    result: Partial<TaskBoardResult> = {},
): TasksListBoardData {
    return {
        query,
        filtersActive: true,
        tableHref: '/tasks?view=table',
        result: {
            layout: 'status',
            columnLimit: 50,
            terminalWindowDays: query.terminalWindowDays ?? 7,
            sort: query.sort ?? 'priority',
            columns: STATUSES.map((status) => {
                const own = cards.filter((card) => card.status === status);
                return {
                    key: status,
                    statuses: [status],
                    total: own.length,
                    cards: own,
                    offset: 0,
                    limit: 50,
                    failed: false,
                };
            }),
            ...result,
        },
    };
}

function wrap(node: React.ReactNode) {
    return (
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            {node}
        </NextIntlClientProvider>
    );
}

const group = (testId: string) => screen.getByTestId(testId);
const choice = (testId: string, name: string) =>
    within(group(testId)).getByRole('button', { name });
const pressed = (testId: string) =>
    within(group(testId))
        .getAllByRole('button')
        .filter((button) => button.getAttribute('aria-pressed') === 'true')
        .map((button) => button.textContent);

const todoTitles = () =>
    within(
        screen
            .getAllByTestId('task-board-column')
            .find((element) => element.getAttribute('data-status') === 'todo')!,
    )
        .queryAllByTestId('task-kanban-card')
        .map((card) => within(card).getAllByRole('link')[1].textContent);

const lastReplaceUrl = () => new URL(`http://x${replace.mock.calls.at(-1)![0]}`);

describe('TasksList — board options on the /tasks board', () => {
    beforeEach(() => {
        replace.mockReset();
        search = 'view=board&label=pricing';
    });

    it('opens on Priority and the last 7 days, and offers every other choice', () => {
        render(
            wrap(
                <TasksList
                    tasks={[]}
                    view="board"
                    board={boardData({ sort: 'priority', terminalWindowDays: 7 })}
                />,
            ),
        );

        expect(within(group('task-board-sort')).getByText('Sort')).toBeTruthy();
        expect(pressed('task-board-sort')).toEqual(['Priority']);
        expect(choice('task-board-sort', 'Recently updated')).toBeTruthy();

        expect(within(group('task-board-done-window')).getByText('Completed')).toBeTruthy();
        expect(pressed('task-board-done-window')).toEqual(['7 days']);
        expect(
            within(group('task-board-done-window'))
                .getAllByRole('button')
                .map((button) => button.textContent),
        ).toEqual(['7 days', '30 days', '90 days', 'All time']);
    });

    it('describes each order on its own button', () => {
        render(wrap(<TasksList tasks={[]} view="board" board={boardData({ sort: 'priority' })} />));
        expect(choice('task-board-sort', 'Priority').getAttribute('title')).toBe(
            'Urgent first, then oldest first.',
        );
        expect(choice('task-board-sort', 'Recently updated').getAttribute('title')).toBe(
            'Most recently updated first.',
        );
    });

    it('writes ?sort=updated to the URL, keeping every other parameter, and presses at once', () => {
        render(
            wrap(
                <TasksList
                    tasks={[]}
                    view="board"
                    board={boardData({ sort: 'priority', terminalWindowDays: 7 })}
                />,
            ),
        );

        fireEvent.click(choice('task-board-sort', 'Recently updated'));

        expect(replace).toHaveBeenCalledTimes(1);
        expect(replace.mock.calls[0][1]).toEqual({ scroll: false });
        const url = lastReplaceUrl();
        expect(url.pathname).toBe('/en/tasks');
        expect(url.searchParams.get('sort')).toBe('updated');
        expect(url.searchParams.get('label')).toBe('pricing');
        expect(url.searchParams.get('view')).toBe('board');
        // A sort change alone does not invent a window.
        expect(url.searchParams.has('done')).toBe(false);
        expect(pressed('task-board-sort')).toEqual(['Recently updated']);
        // The board is re-read in the new order.
        expect(screen.getByTestId('task-board-skeleton')).toBeTruthy();
    });

    it.each([
        ['30 days', '30'],
        ['90 days', '90'],
        ['All time', 'all'],
    ])('writes the %s window to the URL as ?done=%s', (label, param) => {
        render(
            wrap(
                <TasksList
                    tasks={[]}
                    view="board"
                    board={boardData({ sort: 'priority', terminalWindowDays: 7 })}
                />,
            ),
        );

        fireEvent.click(choice('task-board-done-window', label));

        const url = lastReplaceUrl();
        expect(url.searchParams.get('done')).toBe(param);
        expect(url.searchParams.get('view')).toBe('board');
        expect(url.searchParams.has('sort')).toBe(false);
        expect(pressed('task-board-done-window')).toEqual([label]);
    });

    it('keeps a first choice in the URL when a second is made before the first read lands', () => {
        render(
            wrap(
                <TasksList
                    tasks={[]}
                    view="board"
                    board={boardData({ sort: 'priority', terminalWindowDays: 7 })}
                />,
            ),
        );

        fireEvent.click(choice('task-board-sort', 'Recently updated'));
        // The URL and the board read still say priority / 7 days.
        fireEvent.click(choice('task-board-done-window', 'All time'));

        expect(replace).toHaveBeenCalledTimes(2);
        const url = lastReplaceUrl();
        expect(url.searchParams.get('sort')).toBe('updated');
        expect(url.searchParams.get('done')).toBe('all');
        expect(pressed('task-board-sort')).toEqual(['Recently updated']);
        expect(pressed('task-board-done-window')).toEqual(['All time']);
    });

    it('does nothing when the choice already in force is clicked', () => {
        render(
            wrap(
                <TasksList
                    tasks={[]}
                    view="board"
                    board={boardData({ sort: 'priority', terminalWindowDays: 7 })}
                />,
            ),
        );
        fireEvent.click(choice('task-board-sort', 'Priority'));
        fireEvent.click(choice('task-board-done-window', '7 days'));
        expect(replace).not.toHaveBeenCalled();
    });

    it('reproduces a linked board: ?sort=updated&done=all presses both and orders and labels the board', () => {
        search = 'view=board&sort=updated&done=all';
        const cards = [
            task({ title: 'Old urgent', priority: 'p0', updatedAt: '2026-08-01T12:00:00.000Z' }),
            task({ title: 'Fresh low', priority: 'p4', updatedAt: '2026-09-09T12:00:00.000Z' }),
        ];
        render(
            wrap(
                <TasksList
                    tasks={[]}
                    view="board"
                    board={boardData({ sort: 'updated', terminalWindowDays: 'all' }, cards)}
                />,
            ),
        );

        expect(pressed('task-board-sort')).toEqual(['Recently updated']);
        expect(pressed('task-board-done-window')).toEqual(['All time']);
        expect(todoTitles()).toEqual(['Fresh low', 'Old urgent']);
        const done = screen
            .getAllByTestId('task-board-column')
            .find((element) => element.getAttribute('data-status') === 'done')!;
        expect(within(done).getByTestId('task-board-column-window').textContent).toBe('All time');
    });

    it('lets the pending choice lapse once the board read for it arrives', () => {
        const view = render(
            wrap(
                <TasksList
                    tasks={[]}
                    view="board"
                    board={boardData({ sort: 'priority', terminalWindowDays: 7 })}
                />,
            ),
        );
        fireEvent.click(choice('task-board-done-window', 'All time'));
        expect(screen.getByTestId('task-board-skeleton')).toBeTruthy();

        search = 'view=board&done=all';
        view.rerender(
            wrap(
                <TasksList
                    tasks={[]}
                    view="board"
                    board={boardData({ sort: 'priority', terminalWindowDays: 'all' })}
                />,
            ),
        );
        expect(screen.queryByTestId('task-board-skeleton')).toBeNull();
        expect(pressed('task-board-done-window')).toEqual(['All time']);
        expect(screen.getByTestId('task-board')).toBeTruthy();
    });

    it('shows no board options in the Cards or Table views', () => {
        search = 'view=cards';
        render(wrap(<TasksList tasks={[task()]} view="cards" />));
        expect(screen.queryByTestId('task-board-options')).toBeNull();
    });
});

describe('TasksList — what waits for the person looking at the board', () => {
    const counter = () => screen.getByTestId('task-board-waiting');
    const board = (query: TaskBoardQuery, waitingOnYou: number | null, cards: Task[] = []) => (
        <TasksList
            tasks={[]}
            view="board"
            board={boardData(query, cards, { counters: { waitingOnYou } })}
        />
    );

    beforeEach(() => {
        replace.mockReset();
        search = 'view=board&label=pricing';
    });

    it('counts the waiting Tasks and narrows the board to them, keeping the other filters', () => {
        render(wrap(board({}, 3)));
        expect(counter()).toHaveTextContent('3 waiting on you');
        expect(counter()).toHaveAttribute('aria-pressed', 'false');

        fireEvent.click(counter());

        expect(counter()).toHaveAttribute('aria-pressed', 'true');
        expect(lastReplaceUrl().searchParams.get('waiting')).toBe('1');
        expect(lastReplaceUrl().searchParams.get('label')).toBe('pricing');
    });

    it('takes the filter off again, and leaves it behind when another view opens', () => {
        search = 'view=board&waiting=1';
        render(wrap(board({ waitingOnYou: true }, 1, [task()])));
        expect(counter()).toHaveAttribute('aria-pressed', 'true');

        fireEvent.click(counter());
        expect(lastReplaceUrl().searchParams.has('waiting')).toBe(false);

        fireEvent.click(screen.getByRole('button', { name: 'Table' }));
        expect(lastReplaceUrl().searchParams.has('waiting')).toBe(false);
    });

    it('says when nothing waits, and when it could not be counted', () => {
        const { rerender } = render(wrap(board({ waitingOnYou: true }, 0)));
        expect(screen.getByText('No Task is waiting for your decision.')).toBeInTheDocument();

        rerender(wrap(board({}, 0)));
        expect(counter()).toBeDisabled();

        rerender(wrap(board({}, null)));
        expect(counter()).toHaveTextContent('Waiting on you: not counted');
    });

    it('does not claim that nothing waits while a column could not be loaded', () => {
        const data = boardData({ waitingOnYou: true }, [], { counters: { waitingOnYou: 1 } });
        const [first, ...others] = data.result!.columns;
        const partial = { ...data.result!, columns: [{ ...first, failed: true }, ...others] };
        render(wrap(<TasksList tasks={[]} view="board" board={{ ...data, result: partial }} />));
        expect(screen.queryByText('No Task is waiting for your decision.')).toBeNull();
    });

    it('counts down when the cards say that both questions are answered', async () => {
        vi.useFakeTimers();
        const asked = { openDecisions: { count: 1, firstId: 'item-1' } };
        const run = { id: 'run-1', status: 'running' };
        const cards = [task({ ...asked, run } as Partial<Task>), task(asked)];
        render(wrap(board({}, 3, cards)));

        const answered = cards.map((card) => ({ ...card, openDecisions: null }));
        vi.mocked(listTasksWithRunsAction).mockResolvedValueOnce(answered);
        await act(() => vi.advanceTimersByTimeAsync(10_000));
        expect(counter()).toHaveTextContent('1 waiting on you');

        const asksAgain = [{ ...answered[1], ...asked }];
        vi.mocked(listTasksWithRunsAction).mockResolvedValueOnce(asksAgain);
        await act(() => vi.advanceTimersByTimeAsync(10_000));
        expect(counter()).toHaveTextContent('2 waiting on you');
        vi.useRealTimers();
    });

    it('shows no counter for an API that does not count yet', () => {
        render(wrap(<TasksList tasks={[]} view="board" board={boardData({})} />));
        expect(screen.queryByTestId('task-board-waiting')).toBeNull();
    });
});

describe('TasksList — sub-tasks and recurring Tasks on the /tasks board', () => {
    const subtasks = () => screen.getByTestId('task-board-subtasks');
    const recurring = {
        total: 1,
        tasks: [
            {
                id: 'weekly',
                slug: 'T-90',
                title: 'Check the prices',
                state: 'active' as const,
                cadenceRaw: '0 9 * * 1',
                cadenceHuman: 'Mondays at 09:00',
                timezone: 'UTC',
                nextOccurrenceAt: '2030-01-07T09:00:00.000Z',
                lastOccurrenceAt: null,
            },
        ],
    };

    beforeEach(() => {
        replace.mockReset();
        search = 'view=board&label=pricing&recurring=1';
    });

    it('writes "Show sub-tasks" to the address and takes it off again', () => {
        const query: TaskBoardQuery = { includeSubtasks: 'orphans' };
        const { rerender } = render(
            wrap(<TasksList tasks={[]} view="board" board={boardData(query)} />),
        );
        expect(subtasks()).toHaveTextContent('Show sub-tasks');
        expect(subtasks()).toHaveAttribute('aria-pressed', 'false');

        fireEvent.click(subtasks());

        expect(subtasks()).toHaveAttribute('aria-pressed', 'true');
        expect(lastReplaceUrl().search).toBe('?view=board&label=pricing&recurring=1&subtasks=1');

        search = 'view=board&subtasks=1';
        const shown = boardData({ includeSubtasks: true });
        rerender(wrap(<TasksList tasks={[]} view="board" board={shown} />));
        fireEvent.click(subtasks());
        expect(lastReplaceUrl().searchParams.has('subtasks')).toBe(false);
    });

    it('keeps the strip while the recurring Tasks are read as cards', () => {
        const data = boardData({}, [], { recurring });
        render(wrap(<TasksList tasks={[]} view="board" board={data} />));

        fireEvent.click(screen.getByRole('button', { name: 'Show as cards' }));

        expect(lastReplaceUrl().searchParams.get('templates')).toBe('1');
        expect(screen.getByRole('button', { name: 'Remove from the columns' })).toBeTruthy();
        expect(screen.getByText('Check the prices')).toBeTruthy();
    });

    it('does not call the board empty when there are recurring Tasks, or nobody knows', () => {
        const emptyBoard = (result: Partial<TaskBoardResult>) => ({
            ...boardData({}, [], result),
            filtersActive: false,
        });
        const show = (result: Partial<TaskBoardResult>) =>
            wrap(<TasksList tasks={[]} view="board" board={emptyBoard(result)} />);

        const { rerender } = render(show({ recurring }));
        expect(screen.queryByTestId('task-board-empty')).toBeNull();

        expect(screen.queryByTestId('task-recurring-strip-error')).toBeNull();

        rerender(show({ recurring: null }));
        expect(screen.queryByTestId('task-board-empty')).toBeNull();
        expect(screen.queryByTestId('task-recurring-strip')).toBeNull();
        const failure = screen.getByTestId('task-recurring-strip-error');
        expect(failure).toHaveTextContent("Couldn't load the recurring Tasks.");
        expect(within(failure).getByRole('link', { name: 'Open Schedules' })).toHaveAttribute(
            'href',
            '/activity?view=schedules&source=recurring_task',
        );

        rerender(show({ recurring: { total: 0, tasks: [] } }));
        expect(screen.getByTestId('task-board-empty')).toBeTruthy();
        expect(screen.queryByTestId('task-recurring-strip')).toBeNull();
        expect(screen.queryByTestId('task-recurring-strip-error')).toBeNull();
    });
});

describe('TasksList — the Tasks a trigger keeps off the board', () => {
    const hiddenTask = () => task({ title: 'Mail from the form', hiddenFromBoard: true });
    const showHidden = () => screen.getByRole('button', { name: 'Show trigger Tasks' });

    beforeEach(() => {
        replace.mockReset();
    });

    it('writes the choice to the address of the board and takes it off again', () => {
        search = 'view=board&subtasks=1';
        const { rerender } = render(
            wrap(
                <TasksList tasks={[]} view="board" board={boardData({ includeSubtasks: true })} />,
            ),
        );
        expect(showHidden()).toHaveAttribute('aria-pressed', 'false');
        fireEvent.click(showHidden());
        expect(showHidden()).toHaveAttribute('aria-pressed', 'true');
        expect(lastReplaceUrl().search).toBe('?view=board&subtasks=1&hidden=1');

        search = 'view=board&subtasks=1&hidden=1';
        const shown = boardData({ includeSubtasks: true, includeHidden: true }, [hiddenTask()]);
        rerender(wrap(<TasksList tasks={[]} view="board" board={shown} />));
        const chip = screen.getByTestId('task-hidden-chip');
        expect(chip).toHaveTextContent('Hidden');
        expect(chip).toHaveAttribute('title', 'A trigger keeps this off the board.');
        fireEvent.click(showHidden());
        expect(lastReplaceUrl().search).toBe('?view=board&subtasks=1');
    });

    it('stays in the table, on its first page', () => {
        search = 'view=table&search=form&offset=100';
        const { rerender } = render(wrap(<TasksList tasks={[task()]} view="table" />));
        expect(screen.queryByTestId('task-hidden-chip')).toBeNull();
        fireEvent.click(showHidden());
        expect(lastReplaceUrl().search).toBe('?view=table&search=form&hidden=1');

        search = 'view=table&search=form&hidden=1';
        rerender(wrap(<TasksList tasks={[task(), hiddenTask()]} view="table" />));
        expect(showHidden()).toHaveAttribute('aria-pressed', 'true');
        const row = screen.getByRole('row', { name: /Mail from the form/ });
        expect(within(row).getByTestId('task-hidden-chip')).toBeTruthy();
        expect(screen.getAllByTestId('task-hidden-chip')).toHaveLength(1);
    });

    it('shows the Tasks again when a link leads back to the address without it', () => {
        search = 'view=table';
        const { rerender } = render(wrap(<TasksList tasks={[task()]} view="table" />));
        fireEvent.click(showHidden());
        expect(screen.queryByRole('table')).toBeNull();

        search = 'view=table&hidden=1';
        rerender(wrap(<TasksList tasks={[task(), hiddenTask()]} view="table" />));
        expect(screen.getByRole('table')).toBeTruthy();

        search = 'view=table';
        rerender(wrap(<TasksList tasks={[task()]} view="table" />));
        expect(showHidden()).toHaveAttribute('aria-pressed', 'false');
        expect(screen.getByRole('table')).toBeTruthy();
    });

    it('goes along when another view is opened before its page has landed', () => {
        search = 'view=table&subtasks=1';
        const { rerender } = render(wrap(<TasksList tasks={[task()]} view="table" />));
        fireEvent.click(showHidden());
        fireEvent.click(screen.getByRole('button', { name: 'Kanban' }));
        expect(lastReplaceUrl().search).toBe('?view=board&subtasks=1&hidden=1');

        search = 'view=board&subtasks=1&hidden=1';
        const shown = boardData({ includeSubtasks: true, includeHidden: true }, [hiddenTask()]);
        rerender(wrap(<TasksList tasks={[]} view="board" board={shown} />));
        expect(screen.getByTestId('task-hidden-chip')).toBeTruthy();
    });

    it('never leaves the Cards view waiting for a choice made on the board', () => {
        search = 'view=board';
        const { rerender } = render(
            wrap(<TasksList tasks={[]} view="board" board={boardData({})} />),
        );
        fireEvent.click(screen.getByTestId('task-board-subtasks'));
        fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
        expect(lastReplaceUrl().search).toBe('?view=cards&subtasks=1');

        search = 'view=cards&subtasks=1';
        rerender(wrap(<TasksList tasks={[task({ title: 'Check the prices' })]} view="cards" />));
        expect(screen.getByText('Check the prices')).toBeTruthy();
    });

    it('marks a card in the Cards view', () => {
        search = 'view=cards&hidden=1';
        render(wrap(<TasksList tasks={[hiddenTask()]} view="cards" />));
        expect(screen.getByTestId('task-hidden-chip')).toBeTruthy();
    });

    it('is not offered on the list of a Mission, Work or Idea', () => {
        search = '';
        render(wrap(<TasksList tasks={[task()]} />));
        expect(screen.queryByRole('button', { name: 'Show trigger Tasks' })).toBeNull();
    });
});

describe('TasksList — board order on a scoped Mission / Work / Idea list', () => {
    beforeEach(() => {
        replace.mockReset();
        search = '';
    });

    const scoped = [
        task({ title: 'Old urgent', priority: 'p0', updatedAt: '2026-08-01T12:00:00.000Z' }),
        task({ title: 'Fresh low', priority: 'p4', updatedAt: '2026-09-09T12:00:00.000Z' }),
        task({ title: 'Middle high', priority: 'p1', updatedAt: '2026-09-01T12:00:00.000Z' }),
    ];

    function openScopedBoard() {
        render(wrap(<TasksList tasks={scoped} scope={{ key: 'missionId', id: 'mission-1' }} />));
        fireEvent.click(screen.getByRole('button', { name: 'Kanban' }));
    }

    it('opens on Recently updated, the order the list has always shown', () => {
        openScopedBoard();
        expect(pressed('task-board-sort')).toEqual(['Recently updated']);
        expect(todoTitles()).toEqual(['Fresh low', 'Middle high', 'Old urgent']);
    });

    it('offers Priority as a local choice that re-orders without touching the URL', () => {
        openScopedBoard();
        fireEvent.click(choice('task-board-sort', 'Priority'));
        expect(pressed('task-board-sort')).toEqual(['Priority']);
        expect(todoTitles()).toEqual(['Old urgent', 'Middle high', 'Fresh low']);

        fireEvent.click(choice('task-board-sort', 'Recently updated'));
        expect(todoTitles()).toEqual(['Fresh low', 'Middle high', 'Old urgent']);
        expect(replace).not.toHaveBeenCalled();
    });

    it('offers no completed-Task window, because a scoped list is not windowed', () => {
        openScopedBoard();
        expect(screen.queryByTestId('task-board-done-window')).toBeNull();
        expect(screen.queryByTestId('task-board-subtasks')).toBeNull();
    });
});

describe('TasksList — filtered count', () => {
    it('keeps the shown and total counts in reading order on a right-to-left page', () => {
        render(wrap(<TasksList tasks={[task(), task(), task()]} />));
        const count = screen.getByText(
            (_, element) => element?.textContent === '\u20663 / 3\u2069',
        );
        expect(count.tagName).toBe('SPAN');
    });

    it('does not say that no Task is done while older Tasks are not loaded', () => {
        render(wrap(<TasksList tasks={[task(), task(), task()]} total={240} />));

        fireEvent.click(screen.getByRole('button', { name: 'Done' }));

        expect(screen.getByText('Done: none among the 3 Tasks loaded so far.')).toBeInTheDocument();
        expect(screen.queryByText(/No Tasks yet/)).toBeNull();
    });

    it('says that no Task is done once every Task is loaded', () => {
        render(wrap(<TasksList tasks={[task(), task(), task()]} total={3} />));

        fireEvent.click(screen.getByRole('button', { name: 'Done' }));

        expect(screen.getByText('No Tasks yet. (Done)')).toBeInTheDocument();
    });
});

describe('TasksList: the status filter of a long tab', () => {
    const WORK = { key: 'workId', id: 'work-1' } as const;
    const loaded = [task({ title: 'Loaded one' }), task({ title: 'Loaded two' })];
    const blocked = ['A', 'B', 'C', 'D'].map((title) => task({ title, status: 'blocked' }));
    const page = (props: Partial<React.ComponentProps<typeof TasksList>> = {}) =>
        wrap(<TasksList tasks={loaded} total={180} scope={WORK} {...props} />);
    const pick = (status: string) => fireEvent.click(screen.getByRole('button', { name: status }));
    const titles = () => screen.queryAllByRole('heading').map((title) => title.textContent);

    beforeEach(() => {
        replace.mockReset();
        search = '';
        window.history.replaceState(null, '', '/works/work-1/tasks');
    });

    it('asks the server and shows the Tasks that were not loaded', () => {
        const { rerender } = render(page());
        pick('Blocked');
        expect(lastReplaceUrl().searchParams.get('status')).toBe('blocked');

        const withStatus = { status: 'blocked', tasks: blocked, total: 4 } as const;
        rerender(page({ withStatus }));
        expect(titles()).toEqual(['A', 'B', 'C', 'D']);
        expect(screen.queryByTestId('show-more-rows')).toBeNull();

        pick('All');
        expect(titles()).toEqual(['Loaded one', 'Loaded two']);
        expect(screen.getByTestId('show-more-rows')).toHaveTextContent('2 of 180 Tasks');
    });

    it('never shows the answer to an earlier click', () => {
        const { rerender } = render(page());
        pick('Blocked');
        pick('Done');
        rerender(page({ withStatus: { status: 'blocked', tasks: blocked, total: 4 } }));
        expect(titles()).toEqual([]);
    });

    it('opens with the status of the address, and tells none from not loaded', () => {
        search = 'status=blocked';
        const { rerender } = render(
            page({ withStatus: { status: 'blocked', tasks: [], total: 0 } }),
        );
        expect(screen.getByText('No Tasks with the status Blocked.')).toBeInTheDocument();

        rerender(page({ withStatus: { status: 'blocked', tasks: null, total: 0 } }));
        expect(screen.getByText('We could not load your Tasks.')).toBeInTheDocument();
        expect(screen.queryByText(/No Tasks/)).toBeNull();
        expect(screen.getByText(/– \/ 180/)).toBeInTheDocument();
    });

    it('shows the loaded Tasks of the next status while the server answers', async () => {
        let answer = () => {};
        replace.mockReturnValue(
            new Promise<void>((resolve) => {
                answer = resolve;
            }),
        );
        search = 'status=blocked';
        render(page({ withStatus: { status: 'blocked', tasks: [], total: 0 } }));

        pick('To do');
        expect(titles()).toEqual(['Loaded one', 'Loaded two']);
        await act(async () => answer());
    });

    it('lets the router see the address that it writes itself', () => {
        window.history.replaceState({ __NA: true }, '', '/works/work-1/tasks');
        const write = vi.spyOn(window.history, 'replaceState');
        render(page({ tasks: [...loaded, blocked[0]], total: 3 }));
        pick('Blocked');
        expect(write).toHaveBeenCalledTimes(1);
        expect(write.mock.calls[0][0]).toBeNull();
        write.mockRestore();
    });

    it('answers without the server once every Task is loaded, and still writes the address', () => {
        render(page({ tasks: [...loaded, blocked[0]], total: 3 }));
        expect(screen.queryByTestId('show-more-rows')).toBeNull();
        pick('Blocked');
        expect(titles()).toEqual(['A']);
        expect(replace).not.toHaveBeenCalled();
        expect(window.location.search).toBe('?status=blocked');
    });
});

describe('TasksList in German', () => {
    const inGerman = (node: React.ReactNode) => (
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            {node}
        </NextIntlClientProvider>
    );

    it('names the status of a card, and of a row in the table', () => {
        const { rerender } = render(
            inGerman(
                <TasksList tasks={[task({ status: 'in_progress' })]} enableStatusFilter={false} />,
            ),
        );
        expect(screen.getByText('In Bearbeitung')).toBeInTheDocument();

        rerender(
            inGerman(
                <TasksList
                    view="table"
                    tasks={[task({ status: 'in_review' })]}
                    enableStatusFilter={false}
                />,
            ),
        );
        expect(screen.getByText('In Prüfung')).toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: 'Aktualisiert' })).toBeInTheDocument();
    });

    it('names the chosen status when no Task has it', () => {
        render(inGerman(<TasksList tasks={[task({ status: 'todo' })]} />));

        fireEvent.click(screen.getByRole('button', { name: 'In Bearbeitung' }));

        expect(screen.getByText(/\(In Bearbeitung\)$/)).toBeInTheDocument();
    });
});
