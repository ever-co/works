import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { readLocaleBundle } from '@/lib/__tests__/locale-messages';
import type { Task } from '@/lib/api/tasks';
import { TaskRecurringSection } from './TaskRecurringSection';

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/tasks', () => ({
    clearTaskRecurringAction: vi.fn(),
    setTaskRecurringAction: vi.fn(),
}));

const TASK = { id: 't-1', title: 'Water the roses', isRecurring: false } as unknown as Task;

describe('the days a Task repeats on', () => {
    it.each([
        ['en', ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']],
        ['de', ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']],
        ['ja', ['月', '火', '水', '木', '金', '土', '日']],
    ])('have their names in %s, Monday first', async (locale, names) => {
        render(
            <NextIntlClientProvider
                locale={locale}
                messages={readLocaleBundle(locale)}
                timeZone="UTC"
            >
                <TaskRecurringSection task={TASK} />
            </NextIntlClientProvider>,
        );
        await userEvent.click(screen.getByTestId('task-recurring-promote'));

        const days = screen
            .getAllByRole('button')
            .filter((button) => button.hasAttribute('aria-pressed'));
        expect(days.map((button) => button.textContent)).toEqual(names);
        expect(days.map((button) => button.getAttribute('aria-pressed'))).toEqual([
            'true',
            ...Array(6).fill('false'),
        ]);
    });
});
