import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Work } from '@/lib/api/work';
import WorksClient from './works-client';

/** Marie has forty Works and wants to see her Projects only. */

const { getWorks, getWorkStats } = vi.hoisted(() => ({
    getWorks: vi.fn(),
    getWorkStats: vi.fn(),
}));

vi.mock('next-intl', () => {
    // The page searches again whenever this function changes, so it is the same one on every render.
    const translate = (key: string) => key;
    return { useLocale: () => 'en', useTranslations: () => translate };
});
// Next keeps `useSearchParams` in step with `history.replaceState`; so does this stand-in.
vi.mock('next/navigation', async () => {
    const { useMemo, useSyncExternalStore } = await import('react');
    const subscribe = (onChange: () => void) => {
        window.addEventListener('address-changed', onChange);
        return () => window.removeEventListener('address-changed', onChange);
    };
    return {
        useSearchParams: () => {
            const search = useSyncExternalStore(subscribe, () => window.location.search);
            return useMemo(() => new URLSearchParams(search), [search]);
        },
    };
});
vi.mock('@/i18n/navigation', () => ({
    Link: 'a',
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/app/actions/dashboard/works', () => ({ getWorks, getWorkStats }));
vi.mock('@/components/works/WorksCreateComposer', () => ({ WorksCreateComposer: () => null }));
vi.mock('@/components/works/WorksKanbanView', () => ({ WorksKanbanView: () => null }));
vi.mock('@/components/works/WorkList', () => ({
    WorkList: ({ initialWorks }: { initialWorks: Work[] }) => (
        <ul data-testid="works">
            {initialWorks.map((work) => (
                <li key={work.id}>{work.name}</li>
            ))}
        </ul>
    ),
}));
vi.mock('@/components/works/WorkKindFilter', () => ({
    WorkKindFilter: ({
        value,
        kinds,
        onChange,
    }: {
        value: string | null;
        kinds: readonly string[];
        onChange: (kind: string | null) => void;
    }) => (
        <select
            aria-label="type"
            value={value ?? ''}
            onChange={(event) => onChange(event.target.value || null)}
        >
            <option value="" />
            {kinds.map((kind) => (
                <option key={kind} value={kind} />
            ))}
        </select>
    ),
}));

const STATS = { totalWorks: 40, totalItems: 900, generatingCount: 0 };
const GARDEN = [{ id: 'w1', name: 'Garden tools' }] as unknown as Work[];
const OFFICE_MOVE = [{ id: 'w2', name: 'Office move' }] as unknown as Work[];

const replaceState = window.history.replaceState;

function openPageAt(address: string) {
    replaceState.call(window.history, {}, '', address);
}

function renderPage(props: Partial<React.ComponentProps<typeof WorksClient>> = {}) {
    return render(
        <WorksClient
            initialWorks={GARDEN}
            totalWorks={40}
            initialStats={STATS}
            projectWorksEnabled
            {...props}
        />,
    );
}

function chooseType(kind: string) {
    fireEvent.change(screen.getByLabelText('type'), { target: { value: kind } });
}

describe('the type filter of the Works page', () => {
    beforeEach(() => {
        localStorage.clear();
        getWorks.mockReset().mockResolvedValue({ success: true, works: OFFICE_MOVE, total: 1 });
        getWorkStats.mockReset().mockResolvedValue({ success: true, ...STATS });
        openPageAt('/works');
        window.history.replaceState = function (...args) {
            replaceState.apply(window.history, args);
            window.dispatchEvent(new Event('address-changed'));
        };
    });

    afterEach(() => {
        window.history.replaceState = replaceState;
    });

    it('lists only the chosen type and puts it in the address', async () => {
        renderPage();

        chooseType('project');

        expect(await screen.findByText('Office move')).toBeInTheDocument();
        expect(getWorks).toHaveBeenCalledWith(
            expect.objectContaining({ kind: 'project', offset: 0 }),
        );
        expect(window.location.search).toBe('?kind=project');
    });

    it('keeps the type while searching', async () => {
        renderPage();
        chooseType('project');
        await screen.findByText('Office move');

        fireEvent.change(screen.getByPlaceholderText('search'), { target: { value: 'office' } });

        await waitFor(() =>
            expect(getWorks).toHaveBeenLastCalledWith(
                expect.objectContaining({ kind: 'project', search: 'office' }),
            ),
        );
    });

    it('keeps the type on the next page', async () => {
        openPageAt('/works?kind=project');
        renderPage({ initialKind: 'project' });

        fireEvent.click(screen.getByText('pagination.next'));

        await waitFor(() =>
            expect(getWorks).toHaveBeenCalledWith(
                expect.objectContaining({ kind: 'project', offset: 20 }),
            ),
        );
    });

    it('does not ask again for what the page was opened with', async () => {
        openPageAt('/works?kind=project');
        renderPage({ initialWorks: OFFICE_MOVE, totalWorks: 1, initialKind: 'project' });

        await act(() => new Promise((resolve) => setTimeout(resolve, 400)));

        expect(getWorks).not.toHaveBeenCalled();
        expect(screen.getByLabelText('type')).toHaveValue('project');
    });

    it('searches for the words the address was opened with', async () => {
        openPageAt('/works?q=office&kind=project');
        renderPage({ initialKind: 'project' });

        expect(await screen.findByText('Office move')).toBeInTheDocument();
        expect(getWorks).toHaveBeenCalledWith(
            expect.objectContaining({ kind: 'project', search: 'office' }),
        );
        expect(window.location.search).toBe('?kind=project');
    });

    it('searches again for the same words after a page of shorter ones', async () => {
        getWorks.mockResolvedValue({ success: true, works: GARDEN, total: 40 });
        renderPage();
        const search = screen.getByPlaceholderText('search');
        const typed = async (value: string) => {
            fireEvent.change(search, { target: { value } });
            await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
        };

        await typed('garden');
        await typed('ga');
        fireEvent.click(screen.getByText('pagination.next'));
        await waitFor(() =>
            expect(getWorks).toHaveBeenLastCalledWith(
                expect.objectContaining({ search: 'ga', offset: 20 }),
            ),
        );
        await screen.findByText('Garden tools');
        await typed('garden');

        expect(getWorks).toHaveBeenLastCalledWith(
            expect.objectContaining({ search: 'garden', offset: 0 }),
        );
    });

    it('says that this type has no Works, and shows every type again on request', async () => {
        openPageAt('/works?kind=blog');
        getWorks.mockResolvedValue({ success: true, works: GARDEN, total: 40 });
        renderPage({ initialWorks: [], totalWorks: 0, initialKind: 'blog' });

        expect(screen.getByText('kindFilter.empty')).toBeInTheDocument();
        expect(screen.queryByText('empty.action')).toBeNull();
        fireEvent.click(screen.getByText('kindFilter.showAll'));

        expect(await screen.findByText('Garden tools')).toBeInTheDocument();
        expect(window.location.search).toBe('');
    });
});
