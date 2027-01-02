import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { KbDocumentDto } from '@ever-works/contracts';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/app/actions/works/kb-document', () => ({ createKbDocumentAction: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) =>
        React.createElement('a', { href, ...rest }, children),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import { useInheritedSearch } from './KbInheritedGroup';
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
    let found: () => Promise<Response>;
    let asked: string[];

    beforeEach(() => {
        own = [];
        asked = [];
        found = async () => new Response(JSON.stringify([TERMS]), { status: 200 });
        inheritable = new Response(JSON.stringify([TERMS, STYLE]), { status: 200 });
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: string) => {
                if (input.endsWith('/kb/inheritable')) return inheritable;
                if (input.includes('/kb/inheritable?')) {
                    asked.push(input);
                    return found();
                }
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

    describe('when the tree is searched', () => {
        function search(words: string): void {
            const field = screen.getByTestId('kb-workbench-facet-search');
            fireEvent.change(field, { target: { value: words } });
        }

        it('are found by a word that stands only in their text', async () => {
            render(<KbTreePanel workId="w1" />);
            await screen.findByTestId(STYLE_ROW);
            search('refund');

            await waitFor(() => expect(screen.queryByTestId(STYLE_ROW)).toBeNull());
            expect(screen.getByTestId(TERMS_ROW)).toBeTruthy();
            expect(asked).toEqual(['/api/works/w1/kb/inheritable?q=refund&searchBody=true']);
        });

        it('keep their rows, marked as busy, until the answer is there', async () => {
            let answer = (_: Response): void => undefined;
            found = () => new Promise<Response>((resolve) => (answer = resolve));
            render(<KbTreePanel workId="w1" />);
            await screen.findByTestId(STYLE_ROW);
            search('refund');

            await waitFor(() => expect(asked).toHaveLength(1));
            const group = screen.getByTestId('kb-tree-inherited');
            expect(group.getAttribute('aria-busy')).toBe('true');
            expect(screen.getByTestId(STYLE_ROW)).toBeTruthy();

            answer(new Response(JSON.stringify([TERMS]), { status: 200 }));
            await waitFor(() => expect(screen.queryByTestId(STYLE_ROW)).toBeNull());
            expect(group.getAttribute('aria-busy')).toBe('false');
        });

        it('are still being searched when they arrive after the words', async () => {
            const nothing: KbDocumentDto[] = [];
            const documents = [TERMS];
            const { result, rerender } = renderHook(
                (rows: KbDocumentDto[]) => useInheritedSearch('w1', 'refund', rows),
                { initialProps: nothing },
            );
            expect(result.current.searching).toBe(false);

            rerender(documents);
            expect(result.current).toMatchObject({ rows: documents, searching: true });
            await waitFor(() => expect(result.current.searching).toBe(false));
            expect(result.current.rows).toEqual(documents);
        });

        it('match by their title when the text cannot be searched, and the group says so', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            found = async () => new Response('{}', { status: 502 });
            render(<KbTreePanel workId="w1" />);
            await screen.findByTestId(STYLE_ROW);
            search('tone');

            const notice = await screen.findByTestId('kb-tree-inherited-titles-only');
            expect(notice.textContent).toBe('inherited.titlesOnly');
            expect(screen.getByTestId(STYLE_ROW)).toBeTruthy();
            expect(screen.queryByTestId(TERMS_ROW)).toBeNull();
        });

        it('match by their title alone for a single letter', async () => {
            render(<KbTreePanel workId="w1" />);
            await screen.findByTestId(TERMS_ROW);
            search('o');

            await waitFor(() => expect(screen.queryByTestId(TERMS_ROW)).toBeNull());
            expect(screen.getByTestId(STYLE_ROW)).toBeTruthy();
            expect(asked).toEqual([]);
        });
    });
});
