import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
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

const TASK_ID = 'f895f243-8c1d-4b7e-9a51-2d0c6e4b7a10';

function taskEntry(
    id: string,
    actionType: string,
    details: Record<string, unknown>,
): ActivityLogEntry {
    return {
        id,
        userId: 'u1',
        actionType,
        action: actionType,
        status: 'completed',
        summary: `Task ${TASK_ID} — ${actionType}`,
        details: { ...details, resourceType: 'task', resourceId: TASK_ID },
        organizationId: null,
        createdAt: '2026-12-22T09:00:00.000Z',
        updatedAt: '2026-12-22T09:00:00.000Z',
    };
}

const created = taskEntry('a1', 'task_created', {
    slug: 'fix-login',
    title: 'Anmeldeseite reparieren',
});
const moved = taskEntry('a2', 'task_transitioned', {
    from: 'todo',
    to: 'in_progress',
    force: false,
});
const deleted = taskEntry('a3', 'task_deleted', { slug: 'fix-login' });
const merged = {
    ...taskEntry('a4', 'task_merged', { prNumber: 12 }),
    summary: 'Task fix-login — agent merged PR #12 into main',
};

function inGerman(ui: React.ReactNode) {
    return render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            {ui}
        </NextIntlClientProvider>,
    );
}

/** The table's one row of activity; the header row and an expanded panel are not buttons. */
function onlyActivityRow(): HTMLElement {
    const rows = screen.getAllByRole('button').filter((element) => element.tagName === 'TR');
    expect(rows).toHaveLength(1);
    return rows[0];
}

describe('Activity rows of a Task', () => {
    it('names the created Task by its title and links it', () => {
        inGerman(<ActivityTable activities={[created]} loading={false} />);

        const row = onlyActivityRow();
        expect(row).toHaveTextContent('Anmeldeseite reparieren: Erstellt');
        expect(row).not.toHaveTextContent(TASK_ID);
        const link = within(row).getByText('Anmeldeseite reparieren');
        expect(link.closest('a')).toHaveAttribute('href', `/tasks/${TASK_ID}`);
    });

    it('says what happened to a Task whose row stores no title', () => {
        inGerman(<ActivityTable activities={[moved]} loading={false} />);

        const row = onlyActivityRow();
        expect(row).toHaveTextContent('Eine Aufgabe: Verschoben von Zu tun nach In Bearbeitung');
        expect(row).not.toHaveTextContent('task_transitioned');
        expect(within(row).getByText('Eine Aufgabe').closest('a')).toHaveAttribute(
            'href',
            `/tasks/${TASK_ID}`,
        );
    });

    it('names a deleted Task by the slug its row keeps, without a link', () => {
        inGerman(<ActivityTable activities={[deleted]} loading={false} />);

        const row = onlyActivityRow();
        expect(row).toHaveTextContent('fix-login: Gelöscht');
        expect(within(row).getByText('fix-login').closest('a')).toBeNull();
    });

    it('keeps the stored summary of a Task kind it has no sentence for', () => {
        inGerman(<ActivityTable activities={[merged]} loading={false} />);

        expect(
            screen.getByText('Task fix-login — agent merged PR #12 into main'),
        ).toBeInTheDocument();
    });

    it('reads the same on a board card and in the dialog it opens', () => {
        inGerman(<ActivityKanbanView activities={[moved]} />);

        const card = screen.getByRole('button', {
            name: /Verschoben von Zu tun nach In Bearbeitung/,
        });
        expect(card).toHaveTextContent('Eine Aufgabe: Verschoben von Zu tun nach In Bearbeitung');
        expect(within(card).queryByRole('link')).toBeNull();

        fireEvent.click(card);

        const dialog = screen.getByRole('dialog');
        expect(dialog).toHaveTextContent('Eine Aufgabe: Verschoben von Zu tun nach In Bearbeitung');
        expect(within(dialog).getByText('Eine Aufgabe').closest('a')).toHaveAttribute(
            'href',
            `/tasks/${TASK_ID}`,
        );
    });
});
