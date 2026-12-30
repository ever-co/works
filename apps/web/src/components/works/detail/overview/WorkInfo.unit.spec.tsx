import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Work } from '@/lib/api/types-only';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/components/ui/show-datetime', () => ({ useDateTimeText: () => () => '' }));
vi.mock('@/components/ui/InfoPopover', () => ({ InfoPopover: () => null }));
vi.mock('../../shared/WorkKindBadge', () => ({ WorkKindBadge: () => null }));
vi.mock('../WorkDetailContext', () => ({
    useWorkDetail: () => ({ repoLinks: {}, oauthConnection: null }),
}));

import { WorkInfo } from './WorkInfo';

const WORK = {
    id: 'w-1',
    slug: 'balcony-gardens',
    gitProvider: 'github',
    deployProvider: 'vercel',
    createdAt: '2026-12-01T10:00:00.000Z',
} as unknown as Work;

describe('WorkInfo: a long label', () => {
    it('breaks instead of pushing its icon away', () => {
        render(<WorkInfo work={WORK} config={null} />);
        const label = screen.getByText('deployProvider');
        expect(label).toHaveClass('min-w-0', 'break-words', 'hyphens-auto');
        expect(label.parentElement).toHaveClass('[&>svg]:shrink-0');
    });
});

describe('WorkInfo: a Project', () => {
    it('names no provider: it has no repository and is not deployed', () => {
        const project = { ...WORK, kind: 'project' } as unknown as Work;
        render(<WorkInfo work={project} config={null} />);

        expect(screen.queryByText('gitProvider')).toBeNull();
        expect(screen.queryByText('deployProvider')).toBeNull();
        expect(screen.queryByText('repositories')).toBeNull();
    });
});

describe('WorkInfo: the link to the published site', () => {
    const published = { ...WORK, website: 'https://gardens.example.com' };

    it('leads to the site', () => {
        render(<WorkInfo work={published} config={null} />);
        expect(screen.getByText('viewSite')).toHaveAttribute('href', published.website);
    });

    it('is not there while the first site is being built', () => {
        const firstBuild = {
            ...published,
            appLauncher: { live: false },
            currentHealth: { deployment: { readiness: 'pending' } },
            lastRun: { deployment: { startedAt: new Date().toISOString() } },
        } as unknown as Work;
        render(<WorkInfo work={firstBuild} config={null} />);
        expect(screen.queryByText('viewSite')).toBeNull();
    });
});

describe('WorkInfo: the organization', () => {
    it('names the account of the Work when its data was imported from another one', () => {
        const imported = {
            ...WORK,
            organization: true,
            owner: 'acme',
            sourceRepository: {
                relatedRepositories: { data: { owner: 'acme', repo: 'gardens' } },
            },
            repositoryNames: {
                data: 'acme/gardens',
                markdown: 'balcony-club/balcony-gardens',
                website: 'balcony-club/balcony-gardens-website',
            },
        } as unknown as Work;
        render(<WorkInfo work={imported} config={null} />);

        expect(screen.getByText('balcony-club')).toBeInTheDocument();
        expect(screen.queryByText('acme')).not.toBeInTheDocument();
    });
});
