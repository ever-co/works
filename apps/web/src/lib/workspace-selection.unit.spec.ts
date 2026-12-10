import { describe, expect, it } from 'vitest';
import {
    decideWorkspaceRestore,
    encodeWorkspaceSelection,
    readWorkspaceSelection,
    selectionFromActiveScope,
    workspaceSelectionOwner,
    type WorkspaceRestoreInput,
} from './workspace-selection';
import type { WorkspaceScope } from './workspace-scope';

/** An unsigned JWT: the owner is read from `sub`, the signature is the API's business. */
function jwt(payload: Record<string, unknown>): string {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

const ORIGIN = 'https://app.example';
const ACME: WorkspaceScope = { kind: 'organization', slug: 'acme' };
const BETA: WorkspaceScope = { kind: 'organization', slug: 'beta' };
const PERSONAL: WorkspaceScope = { kind: 'personal' };

/** App pages are everything but the doors and the BFF, as the proxy defines them. */
function decide(overrides: Partial<WorkspaceRestoreInput>) {
    return decideWorkspaceRestore({
        pathname: '/works/1',
        referer: null,
        origins: [ORIGIN],
        selection: null,
        isAppPage: (pathname) => !pathname.startsWith('/api/') && pathname !== '/login',
        ...overrides,
    });
}

describe('workspace selection cookie', () => {
    it('belongs to the account, not to one session token', async () => {
        const first = await workspaceSelectionOwner(jwt({ sub: 'user-1', iat: 1 }));
        const refreshed = await workspaceSelectionOwner(jwt({ sub: 'user-1', iat: 2 }));
        const someoneElse = await workspaceSelectionOwner(jwt({ sub: 'user-2', iat: 1 }));

        expect(first).toMatch(/^[0-9a-f]{32}$/);
        expect(refreshed).toBe(first);
        expect(someoneElse).not.toBe(first);
        // The digest, not the id, is what the browser stores.
        expect(first).not.toContain('user-1');
    });

    it('binds an opaque session token to that session', async () => {
        const owner = await workspaceSelectionOwner('opaque-token');
        expect(owner).toMatch(/^[0-9a-f]{32}$/);
        expect(await workspaceSelectionOwner('another-opaque-token')).not.toBe(owner);
    });

    it.each([ACME, PERSONAL])('reads back what it wrote (%o)', (scope) => {
        expect(readWorkspaceSelection(encodeWorkspaceSelection('owner1', scope), 'owner1')).toEqual(
            scope,
        );
    });

    it("never hands one person another person's selection", () => {
        expect(
            readWorkspaceSelection(encodeWorkspaceSelection('owner1', ACME), 'owner2'),
        ).toBeNull();
    });

    it.each([undefined, '', 'owner1', '.org:acme', 'owner1.org:Bad Slug', 'owner1.team:acme'])(
        'treats %o as no selection',
        (value) => {
            expect(readWorkspaceSelection(value, 'owner1')).toBeNull();
        },
    );

    it.each([
        [{ organizationSlug: 'acme' }, ACME],
        [{ organizationSlug: null }, PERSONAL],
        [{ organizationSlug: 'Not A Slug' }, null],
        [{}, null],
        [null, null],
    ])('reads the API answer %o as %o', (body, expected) => {
        expect(selectionFromActiveScope(body)).toEqual(expected);
    });
});

describe('decideWorkspaceRestore — which workspace an unprefixed page opens in', () => {
    // Symptom 2: "clicking around switches to some other org". A link, a server
    // redirect or an API-supplied URL without the /org/<slug> prefix used to
    // drop the tab into the personal workspace.
    describe('navigation from a page of this app keeps the tab where it is', () => {
        it('an Organization tab stays in its Organization', () => {
            expect(
                decide({ referer: `${ORIGIN}/org/acme/works/1/items`, selection: ACME }),
            ).toEqual({ action: 'enter', slug: 'acme' });
        });

        it("another tab's switch does not move it", () => {
            expect(decide({ referer: `${ORIGIN}/org/acme/dashboard`, selection: BETA })).toEqual({
                action: 'enter',
                slug: 'acme',
            });
        });

        it('a personal tab stays personal, whatever was selected elsewhere', () => {
            expect(decide({ referer: `${ORIGIN}/missions`, selection: ACME })).toEqual({
                action: 'stay',
            });
        });

        it('trusts every origin the app is served from', () => {
            expect(
                decide({
                    referer: 'http://internal:3000/org/acme/dashboard',
                    origins: [ORIGIN, 'http://internal:3000'],
                    selection: BETA,
                }),
            ).toEqual({ action: 'enter', slug: 'acme' });
        });
    });

    // Symptom 3: "the selection isn't remembered" — a new tab, a bookmark, a
    // reload of an unprefixed page or a return from another site opened the
    // personal workspace.
    describe('entering through the front door opens the selection', () => {
        it.each([
            ['a new tab or a bookmark', null],
            ['a return from another site', 'https://github.com/login/oauth'],
            ['the landing after a sign-in', `${ORIGIN}/login`],
            ['a malformed Referer', 'not a url'],
            ['a malformed Organization path', `${ORIGIN}/org/Not A Slug/x`],
        ])('%s opens the selected Organization', (_, referer) => {
            expect(decide({ pathname: '/', referer, selection: ACME })).toEqual({
                action: 'enter',
                slug: 'acme',
            });
        });

        it.each(['/', '/dashboard', '/dashboard/'])('%s is a front door', (pathname) => {
            expect(decide({ pathname, selection: ACME })).toEqual({
                action: 'enter',
                slug: 'acme',
            });
        });

        it('opens the personal workspace when that is the selection', () => {
            expect(decide({ pathname: '/', selection: PERSONAL })).toEqual({ action: 'stay' });
        });

        it('asks the account when this browser has no selection yet', () => {
            expect(decide({ pathname: '/', selection: null })).toEqual({ action: 'seed' });
        });
    });

    // A link to a personal page (shared, bookmarked, from an email) must open
    // that page: in an Organization it does not exist.
    it.each(['/works/1', '/agents/9', '/works', '/settings'])(
        'an entry at %s keeps the address it names, without asking the account',
        (pathname) => {
            expect(decide({ pathname, selection: ACME })).toEqual({ action: 'stay' });
            expect(decide({ pathname, selection: null })).toEqual({ action: 'stay' });
        },
    );

    it.each(['/login', '/logout', '/org-invite/abc', '/verify-email/x', '/auth/ever-id/x'])(
        'never moves a door (%s) into a workspace',
        (pathname) => {
            expect(
                decide({ pathname, referer: `${ORIGIN}/org/acme/dashboard`, selection: ACME }),
            ).toEqual({ action: 'stay' });
        },
    );
});
