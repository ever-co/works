import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { KbDocumentDto } from '@ever-works/contracts';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/app/actions/works/kb-document', () => ({ createKbDocumentAction: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) =>
        React.createElement('a', { href, ...rest }, children),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import { KbTreePanel } from './KbTreePanel';

function doc(overrides: Partial<KbDocumentDto>): KbDocumentDto {
    return {
        id: 'd1',
        workId: null,
        organizationId: 'o1',
        path: 'legal/terms.md',
        slug: 'terms',
        title: 'Terms',
        description: null,
        class: 'legal',
        status: 'active',
        source: 'user',
        locked: false,
        ...overrides,
    } as KbDocumentDto;
}

const TERMS = doc({});
const STYLE = doc({ id: 'd2', path: 'style/tone.md', slug: 'tone', title: 'Tone', class: 'style' });
const TERMS_ROW = 'kb-tree-inherited-legal-terms';
const STYLE_ROW = 'kb-tree-inherited-style-tone';

describe("the Organization's documents in the tree of a Work", () => {
    let own: KbDocumentDto[];
    let inheritable: Response;

    beforeEach(() => {
        own = [];
        inheritable = new Response(JSON.stringify([TERMS, STYLE]), { status: 200 });
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: string) => {
                if (input.endsWith('/kb/inheritable')) return inheritable;
                return new Response(JSON.stringify({ items: own, total: own.length }));
            }),
        );
    });

    it('stand in a group of their own and open at the address of the Work', async () => {
        render(<KbTreePanel workId="w1" />);

        const row = await screen.findByTestId(TERMS_ROW);
        expect(row.getAttribute('href')).toBe('/works/w1/kb/legal/terms.md');
        expect(row.textContent).toContain('inherited.badge');
    });

    it('leave the group once the Work has a document at the same path', async () => {
        const override = doc({ id: 'd9', workId: 'w1', organizationId: null });
        own = [override];
        inheritable = new Response(JSON.stringify([override, STYLE]), { status: 200 });
        render(<KbTreePanel workId="w1" />);

        await screen.findByTestId(STYLE_ROW);
        expect(screen.queryByTestId(TERMS_ROW)).toBeNull();
        expect(screen.getByTestId('kb-workbench-group-legal')).toBeTruthy();
    });

    it('follow the class filter of the tree', async () => {
        render(<KbTreePanel workId="w1" />);
        await screen.findByTestId(TERMS_ROW);
        fireEvent.click(screen.getByTestId('kb-workbench-facet-type-style'));

        await waitFor(() => expect(screen.queryByTestId(TERMS_ROW)).toBeNull());
        expect(screen.getByTestId(STYLE_ROW)).toBeTruthy();
        await waitFor(() => expect(screen.queryByTestId('kb-workbench-tree-loading')).toBeNull());
        expect(screen.queryByTestId('kb-workbench-tree-empty')).toBeNull();
    });

    it("leave a short notice and the Work's own tree when they do not load", async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        inheritable = new Response('{}', { status: 502 });
        own = [doc({ id: 'd9', workId: 'w1', title: 'Our own terms' })];
        render(<KbTreePanel workId="w1" />);

        const notice = await screen.findByTestId('kb-tree-inherited-error');
        expect(notice.textContent).toBe('inherited.loadFailed');
        expect(await screen.findByTestId('kb-workbench-group-legal')).toBeTruthy();
    });
});
