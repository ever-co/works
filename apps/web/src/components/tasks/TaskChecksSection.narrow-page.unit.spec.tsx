import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import type { Task } from '@/lib/api/tasks';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('@/app/actions/tasks', () => ({ updateTaskAction: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));

import { TaskChecksSection } from './TaskChecksSection';

const CHECK = { id: 'unit-tests', name: 'Unit tests', kind: 'test', command: 'pnpm test' };

/**
 * On a phone the switch and the button of a check left no room for the number in the field next to
 * them, and the button that saves stuck out of the card.
 */
it.each(['task-checks-editor-remove', 'task-checks-save'])(
    'moves %s to a line of its own when the card is narrow',
    (button) => {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <TaskChecksSection
                    task={{ id: 'task-1', acceptanceChecks: [CHECK] } as Task}
                    initialGateRun={null}
                />
            </NextIntlClientProvider>,
        );
        fireEvent.click(screen.getByTestId('task-checks-edit'));

        const line = screen.getByTestId(button).closest('.justify-between');

        expect(line).toHaveClass('flex-wrap');
    },
);
