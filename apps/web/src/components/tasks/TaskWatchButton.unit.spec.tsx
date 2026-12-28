import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

const getTaskWatchStateAction = vi.fn();
const setTaskWatchAction = vi.fn();
vi.mock('@/app/actions/task-watch', () => ({
    getTaskWatchStateAction: (...args: unknown[]) => getTaskWatchStateAction(...args),
    setTaskWatchAction: (...args: unknown[]) => setTaskWatchAction(...args),
}));
const replace = vi.fn();
vi.mock('@/i18n/navigation', () => ({
    Link: 'a',
    useRouter: () => ({ replace, refresh: vi.fn() }),
}));

import type { TaskWatchState } from '@/lib/api/task-watch.shared';
import { TaskWatchButton } from './TaskWatchButton';

const NOBODY: TaskWatchState = { watching: false, count: 0, unwatchEndsAccess: false };
const ONLY_PAUL: TaskWatchState = { watching: true, count: 1, unwatchEndsAccess: false };

function show(initial: TaskWatchState | null) {
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <TaskWatchButton taskId="t-1" taskSlug="T-1" initial={initial} />
        </NextIntlClientProvider>,
    );
}
const press = (testId: string) =>
    act(async () => {
        fireEvent.click(screen.getByTestId(testId));
    });

describe('TaskWatchButton', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('watches, shows how many people do, and stops', async () => {
        show(NOBODY);
        setTaskWatchAction.mockResolvedValueOnce(ONLY_PAUL).mockResolvedValueOnce(NOBODY);

        await press('task-watch-button');
        expect(setTaskWatchAction).toHaveBeenLastCalledWith('t-1', true);
        expect(screen.getByTestId('task-watch-button')).toHaveTextContent('Unwatch');
        expect(screen.getByLabelText('1 person watches this Task')).toHaveTextContent('1');

        await press('task-watch-button');
        expect(setTaskWatchAction).toHaveBeenLastCalledWith('t-1', false);
        expect(screen.getByLabelText('Nobody watches this Task')).toBeTruthy();
    });

    it('says that nothing changed when the server refuses, and keeps what it showed', async () => {
        show(NOBODY);
        setTaskWatchAction.mockResolvedValue(null);

        await press('task-watch-button');
        expect(screen.getByRole('alert')).toHaveTextContent('nothing changed');
        expect(screen.getByLabelText('Nobody watches this Task')).toBeTruthy();
    });

    it('asks first when stopping closes the Task, then leaves the page', async () => {
        show({ ...ONLY_PAUL, unwatchEndsAccess: true });

        await press('task-watch-button');
        expect(setTaskWatchAction).not.toHaveBeenCalled();
        expect(screen.getByText(/You can open T-1 only because/)).toBeTruthy();

        setTaskWatchAction.mockResolvedValue(NOBODY);
        await press('task-watch-leave');
        expect(setTaskWatchAction).toHaveBeenCalledWith('t-1', false);
        expect(replace).toHaveBeenCalledWith('/tasks');
    });

    it('offers to read again when the first read failed', async () => {
        show(null);
        getTaskWatchStateAction.mockResolvedValue(NOBODY);

        await press('task-watch-retry');
        expect(screen.getByTestId('task-watch-button')).toHaveTextContent('Watch');
    });
});
