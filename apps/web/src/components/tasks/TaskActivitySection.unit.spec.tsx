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

    it('says who did it, and who was asked to review or approve', () => {
        const byJan = { kind: 'user' as const, name: 'Jan' };
        const rows = renderSection('en', [
            {
                ...row('r1', 'task_transitioned', { from: 'in_progress', to: 'in_review' }),
                actor: byJan,
            },
            {
                ...row('r2', 'task_updated', {
                    action: 'task.reviewer_added',
                    reviewerType: 'user',
                    reviewerId: 'u-mateo',
                    name: 'Mateo',
                }),
                actor: byJan,
            },
            {
                ...row('r3', 'task_updated', {
                    action: 'task.approver_added',
                    approverType: null,
                    approverId: null,
                }),
                actor: { kind: 'user', name: null },
            },
            { ...row('r4', 'task_approved', {}), actor: { kind: 'agent', name: null } },
            { ...row('r5', 'task_deleted', {}), actor: { kind: 'system', name: null } },
            row('r6', 'task_created', {}),
            row('r7', 'task_updated', { action: 'task.review_changes_requested' }),
            row('r8', 'task_updated', { action: 'task.review_approved' }),
        ]);

        expect(rows[6]).toHaveTextContent('Asked for changes');
        expect(rows[7]).toHaveTextContent('Said that the work looks good');
        expect(rows[0]).toHaveTextContent('Moved from In progress to In review');
        expect(rows[0]).toHaveTextContent('Jan');
        expect(rows[1]).toHaveTextContent('Asked Mateo to review');
        expect(rows[2]).toHaveTextContent('Approval asked for');
        expect(rows[2]).toHaveTextContent('Somebody');
        expect(rows[3]).toHaveTextContent('An Agent');
        expect(rows[4]).toHaveTextContent('Automatic');
        expect(screen.getAllByTestId('task-activity-actor')).toHaveLength(5);
    });

    it('shows the change of a text that only its writer may read', () => {
        const rows = renderSection('en', [
            row('r1', 'task_updated', { description: { after: null }, title: null }),
        ]);

        expect(rows[0]).toHaveTextContent('Changed: description');
    });
});
