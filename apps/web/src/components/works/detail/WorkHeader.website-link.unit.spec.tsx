import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Work } from '@/lib/api/types-only';
import { WorkHeader } from './WorkHeader';

/** On the page of a comparison the link leads to the same comparison on the published site. */

const nav = vi.hoisted(() => ({ pathname: '/works/w1' }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({
    usePathname: () => nav.pathname,
    Link: ({ href, children }: { href: string; children: ReactNode }) => (
        <a href={href} data-testid="website-link">
            {children}
        </a>
    ),
}));
vi.mock('@/components/ui/show-datetime', () => ({
    SHORT_DATE: {},
    useDateTimeText: () => () => '1 May 2026',
}));
vi.mock('./WorkDetailContext', () => ({
    useWorkDetail: () => ({ repoLinks: null }),
    useWorkPermissions: () => ({ role: 'owner', canEdit: false }),
}));
vi.mock('./WorkAgentsDropdown', () => ({ WorkAgentsDropdown: () => null }));
vi.mock('./WorkPauseControl', () => ({ WorkPauseControl: () => null }));
vi.mock('../shared/WorkKindBadge', () => ({ WorkKindBadge: () => null }));

const SITE = 'https://herbs.example.com';
const work = {
    id: 'w1',
    name: 'Herbs',
    slug: 'herbs',
    kind: 'default',
    website: SITE,
    gitProvider: 'github',
    createdAt: '2026-05-01T09:00:00.000Z',
} as unknown as Work;

function websiteLink(pathname: string): string | null {
    nav.pathname = pathname;
    render(<WorkHeader work={work} />);
    return screen.getByTestId('website-link').getAttribute('href');
}

describe('WorkHeader: the link to the published site', () => {
    afterEach(cleanup);

    it.each([
        '/works/w1/generator/comparisons/basil-or-mint',
        '/org/balcony-club/works/w1/generator/comparisons/basil-or-mint',
        '/org/comparisons/works/w1/generator/comparisons/basil-or-mint',
    ])('leads to the comparison on %s', (pathname) => {
        expect(websiteLink(pathname)).toBe(`${SITE}/comparisons/basil-or-mint`);
    });

    it.each([
        '/works/w1/generator/comparisons',
        '/org/comparisons/works/w1/items',
        '/works/w1/kb/comparisons/basil-or-mint',
    ])('leads to the site itself on %s', (pathname) => {
        expect(websiteLink(pathname)).toBe(SITE);
    });

    it('is not there while the first site is being built', () => {
        const startedAt = new Date().toISOString();
        const firstBuild = {
            ...work,
            appLauncher: { live: false },
            currentHealth: { deployment: { readiness: 'pending' } },
            lastRun: { deployment: { startedAt } },
        } as unknown as Work;
        render(<WorkHeader work={firstBuild} />);

        expect(screen.queryByTestId('website-link')).toBeNull();
    });
});

describe('WorkHeader: the buttons', () => {
    afterEach(cleanup);

    it('stand between the name and the details, so a phone shows them below the name', () => {
        render(<WorkHeader work={work} />);

        const buttons = screen.getByTestId('work-header-actions');
        const name = screen.getByRole('heading', { name: 'Herbs' });
        const slug = screen.getByText('herbs');

        expect(buttons.compareDocumentPosition(name)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
        expect(buttons.compareDocumentPosition(slug)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });
});

describe('WorkHeader: the organization of the Work', () => {
    afterEach(cleanup);

    it('names the account of the Work when its data was imported from another one', () => {
        const imported = {
            ...work,
            organization: true,
            owner: 'acme',
            sourceRepository: {
                relatedRepositories: { data: { owner: 'acme', repo: 'herbs' } },
            },
            repositoryNames: {
                data: 'acme/herbs',
                markdown: 'balcony-club/herbs',
                website: 'balcony-club/herbs-website',
            },
        } as unknown as Work;
        render(<WorkHeader work={imported} />);

        expect(screen.getByText('balcony-club')).toBeInTheDocument();
        expect(screen.queryByText('acme')).not.toBeInTheDocument();
    });
});

describe('WorkHeader: how far the generation is', () => {
    afterEach(cleanup);

    it.each([
        ['website', 1],
        ['project', 0],
    ])('says "not started" for kind %s: %i', (kind, shown) => {
        render(<WorkHeader work={{ ...work, kind } as Work} />);

        expect(screen.getByText('Herbs')).toBeInTheDocument();
        expect(screen.queryAllByText('status.notStarted')).toHaveLength(shown);
        expect(screen.queryAllByText('github')).toHaveLength(shown);
    });
});
