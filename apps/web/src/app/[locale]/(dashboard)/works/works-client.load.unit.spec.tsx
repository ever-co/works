import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Work } from '@/lib/api/work';
import WorksClient from './works-client';

/** Somebody with forty Works must never be invited to create a first one because a read failed. */

const { getWorks, getWorkStats } = vi.hoisted(() => ({
    getWorks: vi.fn(),
    getWorkStats: vi.fn(),
}));

vi.mock('next-intl', () => {
    // The page searches again whenever this function changes, so it is the same one on every render.
    const translate = (key: string) => key;
    return { useLocale: () => 'en', useTranslations: () => translate };
});
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/i18n/navigation', () => ({
    Link: 'a',
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/app/actions/dashboard/works', () => ({ getWorks, getWorkStats }));
vi.mock('@/components/works/WorksCreateComposer', () => ({ WorksCreateComposer: () => null }));
vi.mock('@/components/works/WorksKanbanView', () => ({
    WorksKanbanView: () => <div data-testid="board" />,
}));
vi.mock('@/components/works/WorkList', () => ({
    WorkList: ({ initialWorks }: { initialWorks: Work[] }) => (
        <div data-testid="works">{initialWorks.length}</div>
    ),
}));

const FAILED = { success: false, works: [], total: 0 };
const STATS = { totalWorks: 40, totalItems: 900, generatingCount: 0 };
const ONE_WORK = [{ id: 'w1', name: 'Garden tools' }] as unknown as Work[];

describe('the Works list when it could not be read', () => {
    beforeEach(() => {
        localStorage.clear();
        getWorks.mockReset();
        getWorkStats.mockReset().mockResolvedValue({ success: true, ...STATS });
    });

    it('says so, and shows a dash for each number it does not know', () => {
        render(
            <WorksClient initialWorks={[]} totalWorks={0} initialLoadFailed initialStats={null} />,
        );

        expect(screen.getByRole('alert')).toHaveTextContent('works');
        expect(screen.queryByText('empty.notFound.title')).toBeNull();
        expect(screen.getAllByText('–')).toHaveLength(3);
        expect(screen.queryByText('0')).toBeNull();
    });

    it('shows the list and the numbers once "Try again" works', async () => {
        getWorks.mockResolvedValue({ success: true, works: ONE_WORK, total: 1 });
        render(
            <WorksClient initialWorks={[]} totalWorks={0} initialLoadFailed initialStats={null} />,
        );

        fireEvent.click(screen.getByText('tryAgain'));

        expect(await screen.findByTestId('works')).toHaveTextContent('1');
        expect(await screen.findByText('900')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('keeps the rows it has when a later read fails', async () => {
        getWorks.mockResolvedValue(FAILED);
        render(<WorksClient initialWorks={ONE_WORK} totalWorks={1} initialStats={STATS} />);

        fireEvent.change(screen.getByPlaceholderText('search'), { target: { value: 'garden' } });

        await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
        expect(screen.getByTestId('works')).toHaveTextContent('1');
    });

    it('does not draw an empty board when the board could not be read', async () => {
        localStorage.setItem('works-view-mode', 'kanban');
        getWorks.mockResolvedValue(FAILED);
        render(<WorksClient initialWorks={ONE_WORK} totalWorks={1} initialStats={STATS} />);

        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(screen.queryByTestId('board')).toBeNull();
    });

    it('still offers to create the first Work to somebody who has none', () => {
        const none = { totalWorks: 0, totalItems: 0, generatingCount: 0 };
        render(<WorksClient initialWorks={[]} totalWorks={0} initialStats={none} />);

        expect(screen.getByText('empty.notFound.title')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getAllByText('0')).toHaveLength(3);
    });
});
