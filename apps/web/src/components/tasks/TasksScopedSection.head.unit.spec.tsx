import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Task } from '@/lib/api/tasks';
import de from '../../../messages/de.json';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children?: React.ReactNode; href?: string }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock('./AddExistingTaskButton', () => ({ AddExistingTaskButton: () => null }));
vi.mock('./TasksList', () => ({ TasksList: () => null }));

import { TasksScopedSection } from './TasksScopedSection';

function tasksWithStatus(...statuses: Task['status'][]): Task[] {
    return statuses.map((status, index) => ({ id: `t${index}`, status }) as Task);
}

function renderInGerman(tasks: Task[], scopeLabel: 'Work' | 'Mission' | 'Idea') {
    return render(
        <NextIntlClientProvider locale="de" messages={de}>
            <TasksScopedSection tasks={tasks} scopeLabel={scopeLabel} scopeId="s1" />
        </NextIntlClientProvider>,
    );
}

describe('TasksScopedSection: the head in the page language', () => {
    it('counts the open and the finished Tasks of a Mission', () => {
        const { container } = renderInGerman(tasksWithStatus('done', 'todo', 'blocked'), 'Mission');
        expect(screen.getByRole('heading', { name: 'Aufgaben' })).toBeTruthy();
        expect(container.textContent).toContain('1 / 3 erledigt');
        expect(container.textContent).toContain('2 offene Aufgaben · in dieser Mission');
    });

    it('uses the singular for one open Task', () => {
        const { container } = renderInGerman(tasksWithStatus('todo'), 'Work');
        expect(container.textContent).toContain('1 offene Aufgabe · in diesem Work');
    });

    it('says when there is no Task and when every Task is finished', () => {
        const empty = renderInGerman([], 'Idea');
        expect(empty.container.textContent).toContain('Noch keine Aufgaben · in dieser Idee');
        empty.unmount();
        const finished = renderInGerman(tasksWithStatus('done', 'cancelled'), 'Work');
        expect(finished.container.textContent).toContain('Alle Aufgaben abgeschlossen');
    });

    it('keeps the pair of numbers in order on a right-to-left page', () => {
        const { container } = renderInGerman(tasksWithStatus('done', 'todo'), 'Work');
        expect(container.querySelector('bdi[dir="ltr"]')?.textContent).toBe('1 / 2');
    });

    it('lets the buttons move under the heading when the row is too narrow', () => {
        renderInGerman(tasksWithStatus('todo'), 'Work');
        const buttons = screen.getByText('Neue Aufgabe').parentElement;
        expect(buttons).not.toHaveClass('shrink-0');
        expect(buttons?.parentElement).toHaveClass('flex-wrap');
    });

    it('counts all 240 Tasks when only the first of them are loaded', () => {
        const { container } = render(
            <NextIntlClientProvider locale="de" messages={de}>
                <TasksScopedSection
                    tasks={tasksWithStatus('todo', 'todo')}
                    total={240}
                    counts={{ done: 60, open: 170 }}
                    scopeLabel="Work"
                    scopeId="s1"
                />
            </NextIntlClientProvider>,
        );
        expect(container.textContent).toContain('60 / 240 erledigt');
        expect(container.textContent).toContain('170 offene Aufgaben · in diesem Work');
        expect(container.textContent).toContain('2 von 240 Aufgaben');
        expect(screen.getByRole('button', { name: 'Mehr anzeigen' })).toBeTruthy();
    });

    it('shows no progress when the counts of a long list could not be read', () => {
        const { container } = render(
            <NextIntlClientProvider locale="de" messages={de}>
                <TasksScopedSection
                    tasks={tasksWithStatus('done', 'todo')}
                    total={240}
                    counts={null}
                    scopeLabel="Work"
                    scopeId="s1"
                />
            </NextIntlClientProvider>,
        );
        expect(container.textContent).not.toContain('erledigt');
        expect(container.textContent).toContain('2 von 240 Aufgaben');
    });

    it('offers nothing more once every Task is loaded', () => {
        renderInGerman(tasksWithStatus('todo'), 'Work');
        expect(screen.queryByRole('button', { name: 'Mehr anzeigen' })).toBeNull();
    });
});
