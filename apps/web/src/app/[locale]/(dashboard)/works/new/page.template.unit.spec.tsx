import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

/** `/works/new?template=<slug>`: what the page makes of the template picked on `/new`. */
const { clientProps, disabledKinds, savedDeployChoice } = vi.hoisted(() => ({
    clientProps: { current: null as Record<string, unknown> | null },
    disabledKinds: { current: [] as string[] },
    savedDeployChoice: { current: null as string | null },
}));

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'user-1' }) }));
vi.mock('@/lib/api', () => ({
    gitProvidersAPI: {
        list: async () => ({
            providers: [
                { id: 'github', enabled: true },
                { id: 'gitlab', enabled: true },
                { id: 'gitea', enabled: true },
            ],
        }),
        checkConnection: async (id: string) => ({ connected: id !== 'gitea' }),
    },
    deployAPI: {
        getProviders: async () => ({
            providers: [
                { id: 'k8s', name: 'Kubernetes', enabled: true, configured: true },
                { id: 'vercel', name: 'Vercel', enabled: true, configured: true },
            ],
        }),
    },
    workAPI: {
        getWebsiteTemplates: async () => ({
            templates: [
                { id: 'classic', repositoryOwner: 'ever-works', repositoryName: 'directory' },
                { id: 'web', repositoryOwner: 'ever-works', repositoryName: 'web' },
                { id: 'minimal', repositoryOwner: 'ever-works', repositoryName: 'minimal' },
            ],
        }),
    },
}));
vi.mock('@/lib/api/work-templates.server', () => ({
    fetchWorkTemplateCatalog: async () => [
        {
            slug: 'directory',
            status: 'production',
            templateRepoOwner: 'ever-works',
            templateRepoName: 'directory',
            gitProvider: 'gitlab',
            deployProvider: 'vercel',
        },
        {
            slug: 'directory-minimal',
            status: 'production',
            templateRepoOwner: 'ever-works',
            templateRepoName: 'minimal',
            gitProvider: 'gitea',
        },
    ],
}));
vi.mock('@/lib/api/work-proposals', () => ({ workProposalsAPI: { get: async () => null } }));
vi.mock('@/lib/feature-flags/work-kinds', () => ({
    getDisabledWorkKinds: async () => new Set(disabledKinds.current),
}));
vi.mock('@/lib/works/managed-storage', () => ({
    resolveManagedStorageStatus: async () => ({ managedGitActive: false }),
}));
vi.mock('@/lib/works/onboarding-deploy.server', () => ({
    resolveNewWorkDeployDefault: async (providers: unknown[], fallback: string | null) => ({
        providers,
        defaultProviderId: savedDeployChoice.current ?? fallback,
    }),
}));
vi.mock('./new-work-client', () => ({
    default: (props: Record<string, unknown>) => {
        clientProps.current = props;
        return null;
    },
}));

import NewWorkPage from './page';

async function openWith(template: string | string[] | undefined) {
    const params = { mode: 'ai', kind: 'directory', template };
    render(await NewWorkPage({ searchParams: Promise.resolve(params) }));
    const props = clientProps.current ?? {};
    return {
        template: props.initialTemplateId,
        git: props.defaultProviderId,
        deploy: props.defaultDeployProviderId,
    };
}

beforeEach(() => {
    cleanup();
    clientProps.current = null;
    disabledKinds.current = [];
    savedDeployChoice.current = null;
});

describe('/works/new — the template picked on /new', () => {
    it('opens the form on the template and the connected providers it asks for', async () => {
        expect(await openWith('directory')).toEqual({
            template: 'classic',
            git: 'gitlab',
            deploy: 'vercel',
        });
    });

    it('never replaces the onboarding answer, nor picks a provider that is not connected', async () => {
        savedDeployChoice.current = 'ever-works';
        expect((await openWith('directory')).deploy).toBe('ever-works');
        expect(await openWith('directory-minimal')).toMatchObject({
            template: 'minimal',
            git: 'github',
        });
    });

    it('opens as before without a template, or with one that cannot be created', async () => {
        const asBefore = { template: undefined, git: 'github', deploy: 'k8s' };
        expect(await openWith(undefined)).toEqual(asBefore);
        expect(await openWith('gone')).toEqual(asBefore);
    });

    it('does not carry the template of a kind that is switched off to another kind', async () => {
        disabledKinds.current = ['directory'];
        expect((await openWith('directory')).template).toBeUndefined();
    });
});
