import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/app/actions/tasks', () => ({ updateTaskAction: vi.fn() }));

import { TaskChecksSection } from './TaskChecksSection';

const CHECK = { id: 'repo/check-1', name: 'type-check', kind: 'command', command: 'cargo test' };

function renderCheck(locale: string, durationMs: number) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <TaskChecksSection
                task={{ id: 't1', acceptanceChecks: [CHECK] } as never}
                initialGateRun={
                    {
                        resolvedChecks: [CHECK],
                        checkResults: [{ id: CHECK.id, status: 'green', exitCode: 0, durationMs }],
                    } as never
                }
            />
        </NextIntlClientProvider>,
    );
}

describe('the duration of a check', () => {
    it.each([
        ['en', 820, '820ms'],
        ['en', 4_230, '4.2s'],
        ['en', 72_000, '1m 12s'],
        ['de', 4_230, '4,2 Sek.'],
        ['de', 72_000, '1 Min. 12 Sek.'],
    ])('reads in %s for %s ms', (locale, durationMs, text) => {
        renderCheck(locale, durationMs);

        expect(screen.getByText(text)).toBeInTheDocument();
    });
});
