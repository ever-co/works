import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { announceWorkGone } from '@/components/works/work-gone';
import type { Work } from '@/lib/api/work';
import { WorkSwitcher } from './WorkSwitcher';

/** The header stays while the person walks from page to page, so its list has to forget by itself. */

const { getWorks, toastError } = vi.hoisted(() => ({ getWorks: vi.fn(), toastError: vi.fn() }));

const HERBS = { id: 'herbs', name: 'Herbs', slug: 'herbs', organizationId: null } as Work;
const NOVELS = { id: 'novels', name: 'Novels', slug: 'novels', organizationId: null } as Work;
const RECIPES = { id: 'recipes', name: 'Recipes', slug: 'recipes', organizationId: null } as Work;
const TWO_MINUTES = 120_000;

vi.mock('@/i18n/navigation', () => ({
    usePathname: () => '/works/herbs/items',
    getPathname: ({ href }: { href: string }) => href,
}));
vi.mock('next/navigation', () => ({
    usePathname: () => '/works/herbs/items',
    useSearchParams: () => new URLSearchParams(),
}));
vi.mock('nextjs-toploader/app', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: toastError } }));
vi.mock('@/lib/leave-page', () => ({ openDocument: vi.fn() }));
vi.mock('@/app/actions/dashboard/works', () => ({
    getWorks,
    getWorkForStatusRefresh: () => Promise.resolve(null),
}));
vi.mock('@/lib/hooks/use-dashboard-current-work', () => ({ useDashboardCurrentWork: () => null }));
vi.mock('@/lib/hooks/use-organizations', () => ({
    useOrganizations: () => ({ organizations: [] }),
}));

const realNow = Date.now;

function letTimePass(milliseconds: number) {
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + milliseconds);
}

async function openPage() {
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <WorkSwitcher />
        </NextIntlClientProvider>,
    );
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('Herbs'));
}

async function openMenu() {
    await userEvent.click(screen.getByRole('button'));
    await screen.findAllByRole('option');
}

function shownWorks() {
    return screen.queryAllByRole('option').map((option) => option.textContent);
}

describe('a Work the person can no longer open', () => {
    beforeEach(() => {
        getWorks.mockReset();
        getWorks.mockResolvedValue({ success: true, works: [HERBS, NOVELS, RECIPES] });
        toastError.mockClear();
    });
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    it('leaves the menu as soon as the person left or deleted it', async () => {
        await openPage();
        getWorks.mockResolvedValue({ success: true, works: [HERBS, RECIPES] });
        act(() => announceWorkGone('novels'));

        await openMenu();

        expect(shownWorks()).toEqual([
            expect.stringContaining('Herbs'),
            expect.stringContaining('Recipes'),
        ]);
        await waitFor(() => expect(getWorks).toHaveBeenCalledTimes(2));
    });

    it('leaves the menu when it is opened again later, and the open Work stays', async () => {
        await openPage();
        getWorks.mockResolvedValue({ success: true, works: [RECIPES] });
        letTimePass(TWO_MINUTES);

        await openMenu();

        await waitFor(() => expect(shownWorks()).toHaveLength(2));
        expect(shownWorks()[0]).toContain('Herbs');
        expect(shownWorks()[1]).toContain('Recipes');
    });

    it('asks only once within a minute', async () => {
        await openPage();
        await openMenu();

        expect(getWorks).toHaveBeenCalledTimes(1);
    });

    it('keeps the list when it could not be read again', async () => {
        await openPage();
        getWorks.mockResolvedValue({ success: false, works: [], error: 'No answer' });
        letTimePass(TWO_MINUTES);

        await openMenu();

        await waitFor(() => expect(toastError).toHaveBeenCalledWith('No answer'));
        expect(shownWorks()).toHaveLength(3);
    });

    it('stays away when a list asked for earlier arrives after it was left', async () => {
        await openPage();
        let answer: (value: unknown) => void = () => undefined;
        getWorks.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        letTimePass(TWO_MINUTES);
        await openMenu();
        await waitFor(() => expect(getWorks).toHaveBeenCalledTimes(2));
        await userEvent.keyboard('{Escape}');

        getWorks.mockReturnValue(new Promise(() => undefined));
        act(() => announceWorkGone('novels'));
        await act(async () => answer({ success: true, works: [HERBS, NOVELS, RECIPES] }));
        await openMenu();

        expect(shownWorks()).toHaveLength(2);
        expect(getWorks).toHaveBeenCalledTimes(3);
    });

    it('keeps the results of a search until the search ends', async () => {
        await openPage();
        let answer: (value: unknown) => void = () => undefined;
        getWorks.mockReturnValue(new Promise((resolve) => (answer = resolve)));
        letTimePass(TWO_MINUTES);
        await openMenu();
        await userEvent.clear(screen.getByRole('combobox'));
        await userEvent.type(screen.getByRole('combobox'), 'nov');
        await waitFor(() => expect(shownWorks()).toEqual([expect.stringContaining('Novels')]));

        await act(async () => answer({ success: true, works: [HERBS, RECIPES] }));
        expect(shownWorks()).toEqual([expect.stringContaining('Novels')]);

        await userEvent.clear(screen.getByRole('combobox'));
        await waitFor(() => expect(shownWorks()).toHaveLength(2));
    });
});
