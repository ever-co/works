import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { Work } from '@/lib/api/work';
import { WorkSwitcher } from './WorkSwitcher';

/**
 * Inside an Organization the address starts with `/org/<slug>`. The switcher did not know the Work
 * in it and was missing from the header. Its list holds the Works of every Organization of the
 * person.
 */

const page = vi.hoisted(() => ({ pathname: '/', search: '' }));
const account = vi.hoisted(() => ({ works: [] as Work[] }));
const { replace, openDocument } = vi.hoisted(() => ({
    replace: vi.fn(),
    openDocument: vi.fn(() => Promise.resolve(true)),
}));

const WORKS = [
    { id: 'herbs', name: 'Herbs', slug: 'herbs', organizationId: 'org-balcony' },
    { id: 'tomatoes', name: 'Tomatoes', slug: 'tomatoes', organizationId: 'org-balcony' },
    { id: 'novels', name: 'Novels', slug: 'novels', organizationId: 'org-reading' },
    { id: 'recipes', name: 'Recipes', slug: 'recipes', organizationId: null },
    { id: 'shared', name: 'Shared', slug: 'shared', organizationId: 'org-of-someone-else' },
] as Work[];

vi.mock('@/i18n/navigation', () => ({
    usePathname: () => page.pathname,
    getPathname: ({ href }: { href: string }) => href,
}));
vi.mock('next/navigation', () => ({
    usePathname: () => page.pathname,
    useSearchParams: () => new URLSearchParams(page.search),
}));
vi.mock('nextjs-toploader/app', () => ({ useRouter: () => ({ replace }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/lib/leave-page', () => ({ openDocument }));
vi.mock('@/app/actions/dashboard/works', () => ({
    getWorks: () => Promise.resolve({ success: true, works: account.works }),
    getWorkForStatusRefresh: () => Promise.resolve(null),
}));
vi.mock('@/lib/hooks/use-dashboard-current-work', () => ({ useDashboardCurrentWork: () => null }));
vi.mock('@/lib/hooks/use-organizations', () => ({
    useOrganizations: () => ({
        organizations: [
            { id: 'org-balcony', slug: 'balcony-club', displayName: 'Balcony club' },
            { id: 'org-reading', slug: 'reading-club', displayName: 'Reading club' },
        ],
    }),
}));

function renderSwitcher(pathname: string, search = '') {
    page.pathname = pathname;
    page.search = search;
    return render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <WorkSwitcher />
        </NextIntlClientProvider>,
    );
}

async function openList() {
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('Herbs'));
    await userEvent.click(screen.getByRole('button'));
}

async function choose(name: string) {
    await openList();
    await userEvent.click(await screen.findByRole('option', { name: new RegExp(name) }));
}

describe('WorkSwitcher inside and outside an Organization', () => {
    beforeEach(() => {
        account.works = WORKS;
        replace.mockClear();
        openDocument.mockClear();
    });
    afterEach(cleanup);

    it.each(['/works/herbs/items', '/org/balcony-club/works/herbs/items'])(
        'shows the current Work on %s',
        async (pathname) => {
            renderSwitcher(pathname);

            await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('Herbs'));
        },
    );

    it.each([
        '/works',
        '/org/balcony-club/works',
        '/org/balcony-club/works/new',
        '/org/works/tasks',
    ])('is absent on %s, which is no page of a Work', (pathname) => {
        renderSwitcher(pathname);

        expect(screen.queryByRole('combobox')).toBeNull();
    });

    it('stays inside the Organization, on the same page of the other Work', async () => {
        renderSwitcher('/org/balcony-club/works/herbs/items', 'view=table');
        await choose('Tomatoes');

        const target = '/org/balcony-club/works/tomatoes/items?view=table';
        expect(replace).toHaveBeenCalledExactlyOnceWith(target, { scroll: false });
        expect(openDocument).not.toHaveBeenCalled();
    });

    it('opens a Work of another Organization in that Organization', async () => {
        renderSwitcher('/org/balcony-club/works/herbs/items');
        await choose('Novels');

        expect(openDocument).toHaveBeenCalledExactlyOnceWith(
            '/org/reading-club/works/novels/items',
        );
        expect(replace).not.toHaveBeenCalled();
    });

    it('shows that the other Organization is on its way while earlier saves finish', async () => {
        let finishSaves: (opens: boolean) => void = () => {};
        openDocument.mockImplementationOnce(
            () => new Promise<boolean>((resolve) => (finishSaves = resolve)),
        );
        const { container } = renderSwitcher('/org/balcony-club/works/herbs/items');
        await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('Herbs'));
        expect(container.querySelector('.animate-spin')).toBeNull();

        await choose('Novels');
        expect(container.querySelector('.animate-spin')).not.toBeNull();

        await act(async () => finishSaves(true));
        expect(container.querySelector('.animate-spin')).toBeNull();
    });

    it('opens the Work of an Organization there from the personal workspace too', async () => {
        renderSwitcher('/works/herbs/items');
        await choose('Tomatoes');

        expect(openDocument).toHaveBeenCalledExactlyOnceWith(
            '/org/balcony-club/works/tomatoes/items',
        );
    });

    it.each(['Recipes', 'Shared'])(
        'stays in the workspace for %s, a Work of no Organization of the person',
        async (name) => {
            renderSwitcher('/org/balcony-club/works/herbs');
            await choose(name);

            const target = `/org/balcony-club/works/${name.toLowerCase()}`;
            expect(replace).toHaveBeenCalledExactlyOnceWith(target, { scroll: false });
            expect(openDocument).not.toHaveBeenCalled();
        },
    );

    it('names the workspace of each Work when they lie in more than one', async () => {
        renderSwitcher('/org/balcony-club/works/herbs');
        await openList();

        expect(await screen.findByRole('option', { name: /Tomatoes/ })).toHaveTextContent(
            'Balcony club',
        );
        expect(screen.getByRole('option', { name: /Novels/ })).toHaveTextContent('Reading club');
        expect(screen.getByRole('option', { name: /Recipes/ })).toHaveTextContent('Personal');
        expect(screen.getByRole('option', { name: /Shared/ })).not.toHaveTextContent('Personal');
    });

    it.each([
        ['one Organization', 'org-balcony'],
        ['the personal workspace', null],
    ])('leaves the list as it is when all Works lie in %s', async (_place, organizationId) => {
        account.works = WORKS.slice(0, 2).map((work) => ({ ...work, organizationId }));
        renderSwitcher('/works/herbs');
        await openList();

        await screen.findByRole('option', { name: /Tomatoes/ });
        expect(screen.queryByText('Balcony club')).toBeNull();
        expect(screen.queryByText('Personal')).toBeNull();
    });
});
