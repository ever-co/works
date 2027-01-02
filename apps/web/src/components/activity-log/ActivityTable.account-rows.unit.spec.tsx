import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ActivityLogEntry } from '@/lib/api/activity-log';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ActivityTable } from './ActivityTable';
import { ActivityKanbanView } from './ActivityKanbanView';

vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));
vi.mock('@/components/works/detail/shared/TerminalLogViewer', () => ({
    TerminalLogViewer: () => null,
}));
vi.mock('@/components/works/detail/generator/CancelGenerationButton', () => ({
    CancelGenerationButton: () => null,
}));

const signedIn: ActivityLogEntry = {
    id: 'a1',
    userId: 'u1',
    actionType: 'user_login',
    action: 'user.login',
    status: 'completed',
    summary: 'Signed in',
    createdAt: '2026-12-22T09:00:00.000Z',
    updatedAt: '2026-12-22T09:00:00.000Z',
};

describe('Account rows of the Activity table', () => {
    it('says what happened in the page language', () => {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <ActivityTable activities={[signedIn]} loading={false} />
            </NextIntlClientProvider>,
        );

        const row = screen.getByRole('button', { expanded: false });
        expect(row).toHaveTextContent('Angemeldet');
        expect(row).not.toHaveTextContent('Signed in');
    });

    it('reads the same on a board card', () => {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <ActivityKanbanView activities={[signedIn]} />
            </NextIntlClientProvider>,
        );

        expect(screen.getByText('Angemeldet')).toBeInTheDocument();
        expect(screen.queryByText('Signed in')).toBeNull();
    });
});
