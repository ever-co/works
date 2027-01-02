import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Task } from '@/lib/api/tasks';

const updateTaskPlanningAction = vi.fn();
vi.mock('@/app/actions/tasks', () => ({
    updateTaskPlanningAction: (...args: unknown[]) => updateTaskPlanningAction(...args),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('next-intl', () => ({
    useLocale: () => 'de',
    useTranslations: () => (key: string) => key,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    usePathname: () => '/tasks/t-1',
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
    Link: ({ children }: { children: unknown }) => children,
}));

import { TaskPlanningSection } from './TaskPlanningSection';

/**
 * Review 2026-10-17 U9 (F119): a refused save shows the API's reason. Thrown out of a
 * Server Action, production replaced it with a generic "An error occurred…" text.
 */
describe('TaskPlanningSection', () => {
    it("shows the API's reason when the save is refused", async () => {
        updateTaskPlanningAction.mockResolvedValue({ ok: false, message: 'Task t-1 not found.' });
        render(
            <TaskPlanningSection
                task={{ id: 't-1', dueAt: null, startAt: null, estimateMinutes: null } as Task}
            />,
        );
        fireEvent.change(screen.getByTestId('task-planning-estimate'), { target: { value: '30' } });
        await act(async () => {
            fireEvent.click(screen.getByTestId('task-planning-save'));
        });
        expect(updateTaskPlanningAction).toHaveBeenCalledWith('t-1', { estimateMinutes: 30 });
        expect(screen.getByText('Task t-1 not found.')).toBeTruthy();
    });

    function saveEstimate(typed: string) {
        updateTaskPlanningAction.mockReset();
        updateTaskPlanningAction.mockResolvedValue({ ok: true });
        render(
            <TaskPlanningSection
                task={{ id: 't-1', dueAt: null, startAt: null, estimateMinutes: 90 } as Task}
            />,
        );
        const field = screen.getByTestId('task-planning-estimate');
        fireEvent.change(field, { target: { value: typed } });
        fireEvent.blur(field);
        return act(async () => {
            fireEvent.click(screen.getByTestId('task-planning-save'));
        });
    }

    it.each([
        ['1.000', 1000],
        ['0', 0],
        ['525.600', 525600],
        ['', null],
    ])('saves "%s" on a German page as %s', async (typed, estimateMinutes) => {
        await saveEstimate(typed);

        expect(updateTaskPlanningAction).toHaveBeenCalledWith('t-1', { estimateMinutes });
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it.each(['1,5', '-1', '525.601'])('refuses "%s" and leaves it in the field', async (typed) => {
        await saveEstimate(typed);

        expect(updateTaskPlanningAction).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent('errorEstimate');
        expect(screen.getByTestId('task-planning-estimate')).not.toHaveDisplayValue('90');
    });

    it('gives each field the width a date needs, and wraps when there is no room', () => {
        render(
            <TaskPlanningSection
                task={{ id: 't-1', dueAt: null, startAt: null, estimateMinutes: null } as Task}
            />,
        );
        const fields = screen.getByTestId('task-planning-due').parentElement?.parentElement;
        expect(fields).toHaveClass('grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))]');
    });
});
