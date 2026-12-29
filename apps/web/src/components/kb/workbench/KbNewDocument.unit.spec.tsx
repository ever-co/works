import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { createKbDocumentAction, routerPush } = vi.hoisted(() => ({
    createKbDocumentAction: vi.fn(),
    routerPush: vi.fn(),
}));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/app/actions/works/kb-document', () => ({ createKbDocumentAction }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) =>
        React.createElement('a', { href, ...rest }, children),
    useRouter: () => ({ push: routerPush, replace: vi.fn(), refresh: vi.fn() }),
}));

import { KbStarterCards } from './KbStarterCards';
import { KbTreePanel } from './KbTreePanel';

const BRAND_FACET = 'kb-workbench-facet-type-brand';

function answerJson(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
}

describe('"New document" in the Knowledge Base of a Work', () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        fetchMock.mockImplementation(async (input: string) => {
            if (input.endsWith('/kb/tags')) return answerJson([]);
            return answerJson({ items: [], total: 0 });
        });
        vi.stubGlobal('fetch', fetchMock);
        createKbDocumentAction.mockResolvedValue({
            success: true,
            data: { id: 'd1', path: 'brand/five-rules.md' },
        });
    });

    function listCalls(): number {
        const isList = ([url]: unknown[]) => String(url).includes('/kb/documents');
        return fetchMock.mock.calls.filter(isList).length;
    }

    it('creates a document of the class the tree is filtered to, and opens it', async () => {
        render(<KbTreePanel workId="w1" canCreateDocument />);
        fireEvent.click(await screen.findByTestId(BRAND_FACET));
        fireEvent.click(screen.getByTestId('kb-add-doc-button'));

        const chosenClass = await screen.findByTestId<HTMLSelectElement>('kb-add-doc-class');
        expect(chosenClass.value).toBe('brand');

        const before = listCalls();
        fireEvent.change(screen.getByTestId('kb-add-doc-title'), {
            target: { value: 'Five rules' },
        });
        fireEvent.click(screen.getByTestId('kb-add-doc-confirm'));

        await waitFor(() =>
            expect(routerPush).toHaveBeenCalledWith('/works/w1/kb/brand/five-rules.md'),
        );
        expect(createKbDocumentAction).toHaveBeenCalledWith(
            expect.objectContaining({ workId: 'w1', class: 'brand', title: 'Five rules' }),
        );
        await waitFor(() => expect(listCalls()).toBeGreaterThan(before));
    });

    it('keeps the window and what was typed when the server cannot be reached', async () => {
        createKbDocumentAction.mockRejectedValue(new TypeError('Failed to fetch'));
        render(<KbStarterCards workId="w1" />);
        fireEvent.click(screen.getByTestId('kb-starter-legal'));
        const title = await screen.findByTestId<HTMLInputElement>('kb-add-doc-title');
        fireEvent.change(title, { target: { value: 'Five rules' } });
        fireEvent.click(screen.getByTestId('kb-add-doc-confirm'));

        expect(await screen.findByText('noAnswerToChange')).toBeDefined();
        expect(title.value).toBe('Five rules');
        expect(routerPush).not.toHaveBeenCalled();
    });

    it('is not offered to somebody who may only view the Work', async () => {
        render(<KbTreePanel workId="w1" />);
        await screen.findByTestId('kb-workbench-tree-empty');

        expect(screen.queryByTestId('kb-add-doc-button')).toBeNull();
    });

    it('fills the class, the title and the outline from a starter card', async () => {
        render(<KbStarterCards workId="w1" />);
        fireEvent.click(screen.getByTestId('kb-starter-legal'));
        fireEvent.click(await screen.findByTestId('kb-add-doc-confirm'));

        await waitFor(() =>
            expect(createKbDocumentAction).toHaveBeenCalledWith(
                expect.objectContaining({
                    class: 'legal',
                    title: 'legal.documentTitle',
                    body: 'legal.outline',
                }),
            ),
        );
    });

    it('leaves the outline out when another class is chosen', async () => {
        render(<KbStarterCards workId="w1" />);
        fireEvent.click(screen.getByTestId('kb-starter-legal'));
        fireEvent.change(await screen.findByTestId('kb-add-doc-class'), {
            target: { value: 'research' },
        });
        fireEvent.click(screen.getByTestId('kb-add-doc-confirm'));

        await waitFor(() => expect(createKbDocumentAction).toHaveBeenCalled());
        expect(createKbDocumentAction.mock.calls[0][0].body).toBeUndefined();
    });
});
