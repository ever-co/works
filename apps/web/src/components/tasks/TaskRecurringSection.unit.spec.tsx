import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { hiddenServerError } from '@/lib/__tests__/hidden-server-error';

vi.mock('next-intl', () => ({
    useTranslations: (ns: string) => (key: string) => `${ns}.${key}`,
    useLocale: () => 'en',
}));

vi.mock('next/navigation', () => ({
    useRouter: () => ({ refresh: vi.fn() }),
}));

// `Button` pulls in the locale-aware Link, which would otherwise drag
// next-intl's navigation module (and the real next/navigation) in.
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

const pageTimeZone = vi.hoisted(() => ({ saved: undefined as string | undefined }));
vi.mock('@/components/time-zone/PageTimeZone', () => ({
    usePageTimeZone: () => pageTimeZone.saved,
}));

vi.mock('@/app/actions/tasks', () => ({
    clearTaskRecurringAction: vi.fn(),
    setTaskRecurringAction: vi.fn(),
}));

import { TaskRecurringSection } from './TaskRecurringSection';
import type { Task } from '@/lib/api/tasks';
import { clearTaskRecurringAction, setTaskRecurringAction } from '@/app/actions/tasks';

function makeTask(overrides: Partial<Task> = {}): Task {
    return {
        id: 't-1',
        title: 'Ship it',
        status: 'todo',
        priority: 'medium',
        isRecurring: false,
        ...overrides,
    } as unknown as Task;
}

/**
 * The recurring panel lives in the Task detail rail, so it has to read as
 * one of the rail's cards — same neutral shell, same shared `Select` /
 * `Input` controls, no hardcoded English. These specs pin the parts a
 * restyle can silently break: the section handle, the shared pickers,
 * and the fact that every label comes from the i18n namespace.
 */
describe('TaskRecurringSection', () => {
    it('offers the promote CTA when the Task does not repeat', () => {
        render(<TaskRecurringSection task={makeTask()} />);

        expect(screen.getByTestId('task-recurring-section')).toBeTruthy();
        expect(screen.getByText('dashboard.tasksPage.recurring.inactiveHint')).toBeTruthy();
        expect(screen.getByTestId('task-recurring-promote')).toBeTruthy();
    });

    it('opens the picker on the shared Select, not a bare <select>', async () => {
        const user = userEvent.setup();
        render(<TaskRecurringSection task={makeTask()} />);

        await user.click(screen.getByTestId('task-recurring-promote'));

        const frequency = screen.getByTestId('task-recurring-frequency');
        // The rail's Select renders a listbox trigger button; a native
        // <select> would not carry these.
        expect(frequency.tagName).toBe('BUTTON');
        expect(frequency.getAttribute('aria-haspopup')).toBe('listbox');
        expect(screen.getByTestId('task-recurring-save')).toBeTruthy();
    });

    it('lists the live schedule and the demote action when the Task repeats', () => {
        render(
            <TaskRecurringSection
                task={makeTask({
                    isRecurring: true,
                    recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
                    recurrenceTimezone: 'Europe/Berlin',
                })}
            />,
        );

        expect(screen.getByText('FREQ=WEEKLY;BYDAY=MO')).toHaveAttribute('dir', 'ltr');
        expect(screen.getByText('Europe/Berlin')).toBeTruthy();
        expect(screen.getByTestId('task-recurring-demote')).toBeTruthy();
    });

    it("shows the panel's own text when a production build hides the refusal to stop", async () => {
        const user = userEvent.setup();
        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
        vi.mocked(clearTaskRecurringAction).mockRejectedValueOnce(hiddenServerError());
        render(
            <TaskRecurringSection
                task={makeTask({ isRecurring: true, recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO' })}
            />,
        );

        await user.click(screen.getByTestId('task-recurring-demote'));

        expect((await screen.findByRole('alert')).textContent).toBe(
            'dashboard.tasksPage.recurring.stopError',
        );
        confirmSpy.mockRestore();
    });

    it('refuses a Daily schedule with no time of day instead of saving a time-less rule', async () => {
        // Without BYHOUR a rule takes its time from the slot that last fired,
        // and a slot moved by a spring-forward gap would keep the moved time.
        const user = userEvent.setup();
        vi.mocked(setTaskRecurringAction).mockClear();
        render(<TaskRecurringSection task={makeTask()} />);

        await user.click(screen.getByTestId('task-recurring-promote'));
        await user.clear(document.getElementById('task-recurring-time') as HTMLInputElement);

        const hint = screen.getByTestId('task-recurring-time-required');
        expect(hint.getAttribute('role')).toBe('alert');
        expect(hint.textContent).toBe('dashboard.tasksPage.recurring.errorTimeRequired');
        const save = screen.getByTestId('task-recurring-save') as HTMLButtonElement;
        expect(save.disabled).toBe(true);
        await user.click(save);
        expect(setTaskRecurringAction).not.toHaveBeenCalled();
    });

    async function openAndType(id: string, text: string) {
        const user = userEvent.setup();
        vi.mocked(setTaskRecurringAction).mockClear();
        render(<TaskRecurringSection task={makeTask()} />);
        await user.click(screen.getByTestId('task-recurring-promote'));
        await user.click(screen.getByTestId('task-recurring-frequency'));
        await user.click(await screen.findByRole('option', { name: /monthly/i }));
        const field = document.getElementById(id) as HTMLInputElement;
        await user.clear(field);
        if (text) await user.type(field, text);
        await user.click(screen.getByTestId('task-recurring-save'));
        return field;
    }

    it.each([
        ['task-recurring-max', '1,000', '1000', { recurrenceMaxOccurrences: 1000 }],
        ['task-recurring-max', '12000', '9999', { recurrenceMaxOccurrences: 9999 }],
        ['task-recurring-max', '', '', { recurrenceMaxOccurrences: undefined }],
        [
            'task-recurring-day-of-month',
            '45',
            '31',
            { recurrenceRule: 'FREQ=MONTHLY;BYHOUR=9;BYMINUTE=0;BYMONTHDAY=31' },
        ],
        [
            'task-recurring-day-of-month',
            '',
            '',
            { recurrenceRule: 'FREQ=MONTHLY;BYHOUR=9;BYMINUTE=0' },
        ],
    ])('saves what the field %s shows for "%s"', async (id, typed, shown, saved) => {
        const field = await openAndType(id, typed);

        expect(field).toHaveDisplayValue(shown);
        expect(setTaskRecurringAction).toHaveBeenCalledWith('t-1', expect.objectContaining(saved));
    });

    it.each([
        ['task-recurring-max', 'soon'],
        ['task-recurring-day-of-month', '1.5'],
    ])('asks for a whole number when %s is "%s"', async (id, typed) => {
        await openAndType(id, typed);

        expect(setTaskRecurringAction).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent('wholeNumbersNeeded');
    });

    it('repeats in the time zone saved in Settings, or in the one typed over it', async () => {
        const user = userEvent.setup();
        pageTimeZone.saved = 'Asia/Tokyo';
        vi.mocked(setTaskRecurringAction).mockClear();
        render(<TaskRecurringSection task={makeTask()} />);
        await user.click(screen.getByTestId('task-recurring-promote'));
        const field = document.getElementById('task-recurring-timezone') as HTMLInputElement;
        expect(field).toHaveDisplayValue('Asia/Tokyo');

        await user.clear(field);
        await user.type(field, 'Europe/Berlin');
        await user.click(screen.getByTestId('task-recurring-save'));
        expect(setTaskRecurringAction).toHaveBeenCalledWith(
            't-1',
            expect.objectContaining({ recurrenceTimezone: 'Europe/Berlin' }),
        );
        pageTimeZone.saved = undefined;
    });

    it('does not hold a Custom rule hostage to the hidden time field', async () => {
        // Clear the time under Daily, then switch to Custom: the field is
        // hidden there, so it must not keep Save disabled.
        const user = userEvent.setup();
        render(<TaskRecurringSection task={makeTask()} />);

        await user.click(screen.getByTestId('task-recurring-promote'));
        await user.clear(document.getElementById('task-recurring-time') as HTMLInputElement);
        await user.click(screen.getByTestId('task-recurring-frequency'));
        await user.click(await screen.findByRole('option', { name: /custom/i }));

        expect(document.getElementById('task-recurring-time')).toBeNull();
        expect(screen.queryByTestId('task-recurring-time-required')).toBeNull();
        expect((screen.getByTestId('task-recurring-save') as HTMLButtonElement).disabled).toBe(
            false,
        );
    });
});
