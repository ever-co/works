import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const { list, board } = vi.hoisted(() => ({ list: vi.fn(), board: vi.fn() }));

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/lib/api/tasks', () => ({ tasksAPI: { list, board } }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/components/ui/button', () => ({ Button: () => null }));
vi.mock('@/components/common/PageHeader', () => ({ PageHeader: () => null }));
vi.mock('@/components/record-visibility', () => ({ RecordViewTabs: () => null }));
vi.mock('@/components/tasks/TasksTabsNav', () => ({ TasksTabsNav: () => null }));
vi.mock('@/components/tasks/TasksFilterSelects', () => ({ TasksFilterSelects: () => null }));
vi.mock('@/components/tasks/RecurringStrip', () => ({ RecurringStripField: () => null }));
vi.mock('@/components/fleet/tasks/FleetTaskHandoffGate', () => ({
    FleetTaskHandoffGate: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/components/tasks/TasksList', () => ({
    TasksList: ({ board: data }: { board?: { tableHref: string } }) => <p>{data?.tableHref}</p>,
}));

import TasksPage from './page';

async function open(searchParams: Record<string, string>) {
    return render(await TasksPage({ searchParams: Promise.resolve(searchParams) }));
}

const hiddenField = (container: HTMLElement) =>
    container.querySelector('form input[type="hidden"][name="hidden"]');

beforeEach(() => {
    board.mockReset().mockResolvedValue({ columns: [] });
    list.mockReset().mockResolvedValue({
        data: [{ id: 'one' }],
        meta: { total: 120, limit: 50, offset: 0 },
    });
});

describe('the Tasks page with the Tasks a trigger keeps off the board', () => {
    it('asks the board for them, and keeps the choice for a search and the table', async () => {
        const { container } = await open({ view: 'board', hidden: '1' });

        expect(board).toHaveBeenCalledWith(expect.objectContaining({ includeHidden: true }));
        expect(hiddenField(container)).toHaveAttribute('value', '1');
        expect(screen.getByText('/tasks?view=table&hidden=1')).toBeTruthy();
    });

    it('asks the list for them, and keeps the choice on the next page', async () => {
        await open({ view: 'table', hidden: '1' });

        expect(list).toHaveBeenCalledWith(expect.objectContaining({ includeHidden: true }));
        expect(screen.getByRole('link', { name: 'list.pagination.next' })).toHaveAttribute(
            'href',
            '/tasks?offset=50&view=table&hidden=1',
        );
    });

    it('leaves them out as long as nobody asks', async () => {
        const { container } = await open({ view: 'board' });

        expect(board).toHaveBeenCalledWith(expect.objectContaining({ includeHidden: false }));
        expect(hiddenField(container)).toBeNull();
    });
});
