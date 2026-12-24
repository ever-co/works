import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Work } from '@/lib/api';
import { WorkTabs } from './WorkTabs';

/**
 * A tab was marked when its word stood anywhere in the address, also in the short name of the
 * Organization or in the name of a folder.
 */

const nav = vi.hoisted(() => ({ pathname: '/works/w1' }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({
    usePathname: () => nav.pathname,
    Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));
vi.mock('./WorkDetailContext', () => ({
    useWorkDetail: () => ({ config: {} }),
    useWorkPermissions: () => ({ canGenerate: true, canAccessSettings: true, canDeploy: true }),
}));

const work = { id: 'w1', name: 'Herbs', kind: 'default' } as unknown as Work;

function markedTabs(pathname: string): (string | null)[] {
    nav.pathname = pathname;
    render(<WorkTabs work={work} />);
    const tabs = screen.getAllByRole('link');
    const marked = tabs.filter((tab) => tab.getAttribute('aria-current') === 'page');
    return marked.map((tab) => tab.getAttribute('href'));
}

describe('WorkTabs: the tab of the open page', () => {
    afterEach(cleanup);

    it.each(['activity', 'items', 'tasks', 'kb', 'generator', 'plugins', 'deploy', 'settings'])(
        'marks only the tab of /%s and of the pages below it',
        (part) => {
            const href = `/works/w1/${part}`;
            expect(markedTabs(href)).toEqual([href]);
            cleanup();
            expect(markedTabs(`/org/balcony-club${href}/more`)).toEqual([href]);
        },
    );

    it('marks no second tab for the short name of an Organization', () => {
        expect(markedTabs('/org/deploy-team/works/w1/items')).toEqual(['/works/w1/items']);
        cleanup();
        expect(markedTabs('/org/tasks/works/w1')).toEqual(['/works/w1']);
    });

    it('marks no second tab for a folder in Memory', () => {
        expect(markedTabs('/works/w1/kb/tasks/plan.md')).toEqual(['/works/w1/kb']);
    });
});
