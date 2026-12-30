import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { serverFetch, markRead, ApiResponseError } = vi.hoisted(() => ({
    serverFetch: vi.fn(),
    markRead: vi.fn(async () => undefined),
    ApiResponseError: class extends Error {
        constructor(
            message: string,
            readonly statusCode: number,
        ) {
            super(message);
        }
    },
}));

vi.mock('@/lib/api/server-api', () => ({ serverFetch, serverMutation: vi.fn(), ApiResponseError }));
vi.mock('next/navigation', () => ({
    notFound: () => {
        throw new Error('not found');
    },
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    redirect: ({ href }: { href: string }) => {
        throw new Error(`to ${href}`);
    },
}));
vi.mock('@/lib/current-workspace', () => ({ inCurrentWorkspace: async (href: string) => href }));
vi.mock('@/components/memory/company-documents/CompanyDocumentEditor', () => ({
    CompanyDocumentEditor: ({ readRevision }: { readRevision: number }) => (
        <p data-read-revision={readRevision}>editor</p>
    ),
}));
vi.mock('@/components/knowledge/library-client', () => ({ knowledgeLibraryClient: { markRead } }));
vi.mock('@/components/works/detail/kb/KbDocumentView', () => ({
    KbDocumentView: () => <p>text</p>,
}));

import { KB_LIBRARY_READ_DWELL_MS } from '@ever-works/contracts';
import CompanyDocumentPage from './page';

const ROW = { id: 'doc-1', organizationId: 'org-1', workId: null, path: 'legal/a.md' };
const DOCUMENT = { ...ROW, title: 'Terms', class: 'legal', status: 'active', body: 'Text' };

function answers(row: object, document: object = DOCUMENT) {
    serverFetch.mockImplementation(async (endpoint: string) =>
        endpoint.startsWith('/knowledge/') ? row : document,
    );
}

/** Each test has its own id: the page asks once per id and request. */
async function show(docId: string) {
    render(await CompanyDocumentPage({ params: Promise.resolve({ docId, locale: 'en' }) }));
}

describe('the page of a company document', () => {
    beforeEach(() => vi.clearAllMocks());
    afterEach(cleanup);

    it('opens the editor for who may change it', async () => {
        answers({ ...ROW, canEdit: true });
        await show('a');
        expect(screen.getByText('editor')).toBeTruthy();
        expect(serverFetch).toHaveBeenCalledWith('/organizations/org-1/kb/documents/doc-1');
    });

    it('shows the text to a member who may only read', async () => {
        answers({ ...ROW, canEdit: false });
        await show('b');
        expect(screen.getByText('text')).toBeTruthy();
        expect(screen.getByTestId('company-document-state').textContent).toBe('stateActive');
        expect(screen.queryByText('editor')).toBeNull();
    });

    it('shows the text of a locked document', async () => {
        answers({ ...ROW, canEdit: true }, { ...DOCUMENT, locked: true, lockMode: 'full' });
        await show('c');
        expect(screen.queryByText('editor')).toBeNull();
    });

    describe('once it was on screen for two seconds', () => {
        beforeEach(() => void vi.useFakeTimers());
        afterEach(() => void vi.useRealTimers());

        const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

        it('counts as read, in the version that was shown', async () => {
            answers({ ...ROW, revision: 3, readState: 'updated' }, { ...DOCUMENT, revision: 3 });
            await show('h');
            await wait(KB_LIBRARY_READ_DWELL_MS - 1);
            expect(markRead).not.toHaveBeenCalled();
            await wait(1);
            await wait(KB_LIBRARY_READ_DWELL_MS);
            expect(markRead.mock.calls).toEqual([['doc-1', 3]]);
        });

        it('is not marked again when it was read before', async () => {
            answers({ ...ROW, revision: 3, readState: 'read' }, { ...DOCUMENT, revision: 3 });
            await show('i');
            await wait(KB_LIBRARY_READ_DWELL_MS);
            expect(markRead).not.toHaveBeenCalled();
        });
    });

    it('tells the editor which version was read', async () => {
        answers({ ...ROW, canEdit: true, revision: 3, readState: 'read' });
        await show('j');
        expect(screen.getByText('editor').dataset.readRevision).toBe('3');
    });

    it('sends a document of a Work to its workbench', async () => {
        answers({ ...ROW, workId: 'w-1' });
        await expect(show('d')).rejects.toThrow('to /works/w-1/kb/legal/a.md');
    });

    it('answers not found for a document deleted while the page opens', async () => {
        serverFetch.mockResolvedValueOnce({ ...ROW, canEdit: true });
        serverFetch.mockRejectedValueOnce(new ApiResponseError('gone', 404));
        await expect(show('g')).rejects.toThrow('not found');
    });

    it('answers not found for an unknown document, and lets a failure through', async () => {
        serverFetch.mockRejectedValueOnce(new ApiResponseError('no', 404));
        await expect(show('e')).rejects.toThrow('not found');
        serverFetch.mockRejectedValueOnce(new ApiResponseError('down', 503));
        await expect(show('f')).rejects.toThrow('down');
    });
});
