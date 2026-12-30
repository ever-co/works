import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { WorkMemberRole } from '@/lib/api/enums';
import type { Work } from '@/lib/api/types-only';

const settings = vi.hoisted(() => ({ work: null as unknown }));

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: { value?: string }) => {
        if (key === 'worksConfig.applied') return `applied ${values?.value}`;
        return key;
    },
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/app/actions/dashboard/works', () => ({ updateWorkSchedule: vi.fn() }));
vi.mock('@/app/actions/work-source-repository', () => ({ checkRepositoryName: vi.fn() }));
vi.mock('./SettingsContext', () => ({ useSettings: () => ({ context: settings }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { SourceSettings } from './SourceSettings';

describe('SourceSettings: the website repository in use', () => {
    it('is under the account of the Work when its data was imported from another one', () => {
        settings.work = {
            id: 'w-1',
            slug: 'recipes',
            owner: 'acme',
            sourceRepository: {
                url: 'https://github.com/acme/recipes',
                owner: 'acme',
                repo: 'recipes',
                type: 'data_repo',
                worksConfig: { websiteRepo: 'recipes-site' },
                relatedRepositories: { data: { owner: 'acme', repo: 'recipes' } },
            },
            repositoryNames: {
                data: 'acme/recipes',
                markdown: 'marie/recipes',
                website: 'marie/recipes-website',
            },
        } as unknown as Work;
        render(<SourceSettings />);

        expect(screen.getByText('applied marie/recipes-website')).toBeInTheDocument();
    });
});

describe('SourceSettings: a repository that was renamed or moved', () => {
    function showWork(overrides: Partial<Work>) {
        settings.work = {
            id: 'w-1',
            slug: 'recipes',
            owner: 'acme',
            gitProvider: 'github',
            userRole: WorkMemberRole.MANAGER,
            sourceRepository: {
                url: 'https://github.com/acme/recipes',
                owner: 'acme',
                repo: 'recipes',
                type: 'link_existing',
            },
            ...overrides,
        } as unknown as Work;
        render(<SourceSettings />);
    }

    it('can be looked up on GitHub next to its name', () => {
        showWork({});

        expect(screen.getByRole('link', { name: 'acme/recipes' })).toBeInTheDocument();
        expect(screen.getByTestId('repository-name-check')).toBeInTheDocument();
    });

    it.each([
        ['another Git provider', { gitProvider: 'gitlab' }],
        ['a person who may only read the Work', { userRole: WorkMemberRole.VIEWER }],
    ])('keeps only the name for %s', (_case, overrides) => {
        showWork(overrides);

        expect(screen.getByRole('link', { name: 'acme/recipes' })).toBeInTheDocument();
        expect(screen.queryByTestId('repository-name-check')).toBeNull();
    });
});
