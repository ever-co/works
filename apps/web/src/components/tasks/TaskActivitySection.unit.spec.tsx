import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { TaskActivityRow } from '@/lib/api/tasks';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { TaskActivitySection } from './TaskActivitySection';

vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));

const TASK_ID = 'f895f243-8c1d-4b7e-9a51-2d0c6e4b7a10';

function row(id: string, actionType: string, details: Record<string, unknown>): TaskActivityRow {
    return {
        id,
        actionType,
        action: actionType,
        status: 'completed',
        summary: `Task ${TASK_ID} — ${actionType}`,
        details: { ...details, resourceType: 'task', resourceId: TASK_ID },
        createdAt: '2026-12-22T09:00:00.000Z',
    };
}

function renderSection(locale: string, rows: TaskActivityRow[]) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <TaskActivitySection rows={rows} />
        </NextIntlClientProvider>,
    );
    return screen.getAllByTestId('task-activity-row');
}

describe("A Task's activity", () => {
    it('says what happened in each row, in the page language', () => {
        const rows = renderSection('de', [
            row('r1', 'task_created', { slug: 'fix-login', title: 'Anmeldeseite reparieren' }),
            row('r2', 'task_updated', {
                priority: { before: 'low', after: 'high' },
                title: { before: 'Anmeldeseite reparieren', after: 'Anmeldung reparieren' },
            }),
            row('r3', 'task_transitioned', { from: 'todo', to: 'in_progress', force: false }),
            row('r4', 'task_updated', { scheduledAt: null }),
            row('r5', 'task_blocker_added', { blockedByTaskId: 't2' }),
        ]);

        expect(rows[0]).toHaveTextContent('Erstellt');
        expect(rows[1]).toHaveTextContent('Geändert: Titel und Priorität');
        expect(rows[2]).toHaveTextContent('Verschoben von Zu tun nach In Bearbeitung');
        expect(rows[3]).toHaveTextContent('Geplanter Lauf entfernt');
        expect(rows[4]).toHaveTextContent('Durch eine andere Aufgabe blockiert');
        for (const shown of rows) {
            expect(shown).not.toHaveTextContent(TASK_ID);
        }
    });

    it('names the kind of each row instead of its code', () => {
        const rows = renderSection('de', [
            row('r1', 'task_created', { slug: 'fix-login', title: 'Anmeldeseite reparieren' }),
            row('r2', 'task_transitioned', { from: 'todo', to: 'done', force: false }),
        ]);

        expect(rows[0]).toHaveTextContent('Aufgabe erstellt');
        expect(rows[0]).not.toHaveTextContent('task_created');
        expect(rows[1]).toHaveTextContent('Aufgabe verschoben');
    });

    it('lists the changed fields the way the language lists things', () => {
        const rows = renderSection('ja', [
            row('r1', 'task_updated', {
                description: { before: 'a', after: 'b' },
                dueAt: { before: null, after: '2026-12-31T00:00:00.000Z' },
            }),
        ]);

        expect(rows[0]).toHaveTextContent('変更: 説明、期限');
    });

    it('keeps the stored text of a row it has no sentence for', () => {
        const merged = {
            ...row('r1', 'task_merged', { prNumber: 12 }),
            summary: 'Task fix-login — agent merged PR #12 into main',
        };
        const rows = renderSection('de', [merged]);

        expect(rows[0]).toHaveTextContent('Task fix-login — agent merged PR #12 into main');
    });
});
