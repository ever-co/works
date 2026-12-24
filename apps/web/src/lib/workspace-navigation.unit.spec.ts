import { afterEach, describe, expect, it, vi } from 'vitest';
const { waitForEarlierActions } = vi.hoisted(() => ({
    waitForEarlierActions: vi.fn(async () => {}),
}));
vi.mock('./leave-page', () => ({ waitForEarlierActions }));

import {
    navigateToWorkspaceDashboard,
    navigateToWorkspacePage,
    persistActiveOrganization,
    persistWorkspaceSelection,
    readWorkspaceSelection,
} from './workspace-navigation';

describe('navigateToWorkspaceDashboard', () => {
    it('performs a canonical same-origin document navigation for an Organization', async () => {
        const assign = vi.fn();

        navigateToWorkspaceDashboard(
            { kind: 'organization', slug: 'ever' },
            { origin: 'https://works.example', assign },
        );

        await vi.waitFor(() =>
            expect(assign).toHaveBeenCalledWith('https://works.example/org/ever/dashboard'),
        );
    });

    it('lets the saves made on this page finish first', async () => {
        let savesAreDone = () => {};
        waitForEarlierActions.mockReturnValueOnce(
            new Promise<void>((resolve) => (savesAreDone = resolve)),
        );
        const assign = vi.fn();

        navigateToWorkspaceDashboard(
            { kind: 'organization', slug: 'ever' },
            { origin: 'https://works.example', assign },
        );
        await Promise.resolve();
        expect(assign).not.toHaveBeenCalled();

        savesAreDone();
        await vi.waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    });

    it('uses the explicit unprefixed personal dashboard contract', async () => {
        const assign = vi.fn();

        navigateToWorkspaceDashboard(
            { kind: 'personal' },
            { origin: 'https://works.example', assign },
        );

        await vi.waitFor(() =>
            expect(assign).toHaveBeenCalledWith('https://works.example/dashboard'),
        );
    });

    // The proxy keeps an unprefixed request from an Organization page in that
    // Organization; a switch to the personal workspace must not name the page
    // it leaves, or it would be sent straight back.
    it('leaves without a Referer by default', async () => {
        const clicked: HTMLAnchorElement[] = [];
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
            this: HTMLAnchorElement,
        ) {
            clicked.push(this);
        });

        navigateToWorkspaceDashboard({ kind: 'personal' });

        await vi.waitFor(() => expect(clicked).toHaveLength(1));
        expect(clicked[0].href).toBe(`${window.location.origin}/dashboard`);
        expect(clicked[0].rel).toBe('noreferrer');
        expect(clicked[0].isConnected).toBe(false);
        click.mockRestore();
    });
});

describe('navigateToWorkspacePage', () => {
    it('opens a page of the personal workspace at its unprefixed address', async () => {
        const assign = vi.fn();

        navigateToWorkspacePage({ kind: 'personal' }, '/agents/agent-1', {
            origin: 'https://works.example',
            assign,
        });

        await vi.waitFor(() =>
            expect(assign).toHaveBeenCalledWith('https://works.example/agents/agent-1'),
        );
    });

    it('opens a page of an Organization under its prefix', async () => {
        const assign = vi.fn();

        navigateToWorkspacePage({ kind: 'organization', slug: 'ever' }, '/agents/agent-1', {
            origin: 'https://works.example',
            assign,
        });

        await vi.waitFor(() =>
            expect(assign).toHaveBeenCalledWith('https://works.example/org/ever/agents/agent-1'),
        );
    });

    it('leaves without a Referer by default', async () => {
        const clicked: HTMLAnchorElement[] = [];
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
            this: HTMLAnchorElement,
        ) {
            clicked.push(this);
        });

        navigateToWorkspacePage({ kind: 'personal' }, '/agents/agent-1');

        await vi.waitFor(() => expect(clicked).toHaveLength(1));
        expect(clicked[0].href).toBe(`${window.location.origin}/agents/agent-1`);
        expect(clicked[0].rel).toBe('noreferrer');
        click.mockRestore();
    });
});

describe('persistActiveOrganization', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('persists the exact Organization slug with the scoped browser transport', async () => {
        window.history.replaceState({}, '', '/org/ever/works');
        const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
            Response.json({ organizationSlug: 'new-company' }, { status: 200 }),
        );
        vi.stubGlobal('fetch', fetchMock);

        await persistActiveOrganization('new-company');

        const [url, init] = fetchMock.mock.calls[0] as [RequestInfo | URL, RequestInit];
        expect(url).toBe('/api/users/me/scope');
        expect(new Headers(init.headers).get('x-ever-workspace')).toBe('org:ever');
        expect(JSON.parse(String(init.body))).toEqual({ organizationSlug: 'new-company' });
    });

    it('rejects a failed membership-validated persistence response', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({ error: 'Not found' }, { status: 404 })),
        );

        await expect(persistActiveOrganization('revoked-company')).rejects.toThrow(
            'Failed to persist active Organization (404)',
        );
    });

    it('rejects a response that persisted a different Organization', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({ organizationSlug: 'yo' }, { status: 200 })),
        );

        await expect(persistActiveOrganization('ever')).rejects.toThrow(
            'The persisted active Organization did not match the selection',
        );
    });
});

describe('persistWorkspaceSelection', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('saves the personal workspace as no Organization', async () => {
        const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
            Response.json({ organizationSlug: null }, { status: 200 }),
        );
        vi.stubGlobal('fetch', fetchMock);

        await persistWorkspaceSelection({ kind: 'personal' });

        const init = fetchMock.mock.calls[0][1] as RequestInit;
        expect(JSON.parse(String(init.body))).toEqual({ organizationSlug: null });
    });

    it('rejects an answer that kept an Organization', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({ organizationSlug: 'ever' }, { status: 200 })),
        );

        await expect(persistWorkspaceSelection({ kind: 'personal' })).rejects.toThrow(
            'The persisted active Organization did not match the selection',
        );
    });
});

describe('readWorkspaceSelection', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it.each([
        [{ organizationSlug: 'ever' }, { kind: 'organization', slug: 'ever' }],
        [{ organizationSlug: null }, { kind: 'personal' }],
    ])('reads %o as %o', async (answer, expected) => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json(answer, { status: 200 })),
        );

        await expect(readWorkspaceSelection()).resolves.toEqual(expected);
    });

    it('rejects a failed or malformed answer', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({}, { status: 500 })),
        );
        await expect(readWorkspaceSelection()).rejects.toThrow();

        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({ organizationSlug: 'Not A Slug' }, { status: 200 })),
        );
        await expect(readWorkspaceSelection()).rejects.toThrow('Invalid workspace scope');
    });
});
