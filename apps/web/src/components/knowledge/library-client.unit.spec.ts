import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { browserApiFetchMock } = vi.hoisted(() => ({ browserApiFetchMock: vi.fn() }));
vi.mock('@/lib/api/browser-api', () => ({ browserApiFetch: browserApiFetchMock }));

import {
    LibraryRequestError,
    downloadErrorKey,
    filenameFromDisposition,
    folderErrorKey,
    knowledgeLibraryClient,
    pinErrorKey,
} from './library-client';
import { takeReaderStateChange } from './reader-state-signal';

function json(status: number, body: unknown) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
    });
}

describe('knowledgeLibraryClient', () => {
    beforeEach(() => browserApiFetchMock.mockReset());

    it('goes through the scoped browser transport, never a bare fetch', async () => {
        browserApiFetchMock.mockResolvedValue(
            json(200, { documents: [], nextCursor: null, total: 0, unreadCount: 0 }),
        );

        await knowledgeLibraryClient.list({ folderId: 'unfiled' });

        const [url, init] = browserApiFetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('/api/knowledge/library?folderId=unfiled');
        expect(init.cache).toBe('no-store');
    });

    it('files with a JSON body of ids and the folder', async () => {
        browserApiFetchMock.mockResolvedValue(json(200, { filed: 2, folderId: 'f1' }));

        await expect(knowledgeLibraryClient.file(['a', 'b'], 'f1')).resolves.toEqual({
            filed: 2,
            folderId: 'f1',
        });

        const [url, init] = browserApiFetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('/api/knowledge/documents/file');
        expect(init.method).toBe('PATCH');
        expect(JSON.parse(String(init.body))).toEqual({ documentIds: ['a', 'b'], folderId: 'f1' });
        expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    });

    describe('a library that is opened later', () => {
        beforeEach(() => void takeReaderStateChange());

        const moves: [string, () => Promise<unknown>][] = [
            ['a move into a folder', () => knowledgeLibraryClient.file(['a'], 'f1')],
            ['an archive', () => knowledgeLibraryClient.archive('a')],
            ['a restore', () => knowledgeLibraryClient.unarchive('a')],
            ['a deleted folder', () => knowledgeLibraryClient.deleteFolder('f1')],
        ];

        it.each(moves)('loads itself again after %s', async (_name, move) => {
            browserApiFetchMock.mockResolvedValue(json(200, {}));
            await move();
            expect(takeReaderStateChange()).toBe(true);
        });

        it.each(moves)('keeps its rows after %s that was refused', async (_name, move) => {
            browserApiFetchMock.mockResolvedValue(json(403, {}));
            await expect(move()).rejects.toBeInstanceOf(LibraryRequestError);
            expect(takeReaderStateChange()).toBe(false);
        });
    });

    it('marks and pins one document through its own routes', async () => {
        browserApiFetchMock.mockImplementation(async () => json(200, { documentId: 'a' }));

        await knowledgeLibraryClient.markRead('a', 3);
        await knowledgeLibraryClient.markUnread('a');
        await knowledgeLibraryClient.pin('a');
        await knowledgeLibraryClient.unpin('a');

        const calls = browserApiFetchMock.mock.calls.map(([url, init]) => [
            (init as RequestInit).method,
            url,
        ]);
        expect(calls).toEqual([
            ['POST', '/api/knowledge/documents/a/read'],
            ['POST', '/api/knowledge/documents/a/unread'],
            ['POST', '/api/knowledge/documents/a/pin'],
            ['DELETE', '/api/knowledge/documents/a/pin'],
        ]);
        const [, readInit] = browserApiFetchMock.mock.calls[0] as [string, RequestInit];
        expect(JSON.parse(String(readInit.body))).toEqual({ revision: 3 });
    });

    it('takes a large folder mark back in batches the API accepts', async () => {
        browserApiFetchMock.mockImplementation(async () => json(200, { restored: 1 }));
        const entries = Array.from({ length: 450 }, (_value, index) => ({
            documentId: `doc-${index}`,
            markedRevision: 2,
            previousRevision: null,
        }));

        await knowledgeLibraryClient.undoFolderRead(entries);

        const sent = browserApiFetchMock.mock.calls.map(
            ([, init]) => JSON.parse(String((init as RequestInit).body)).entries as unknown[],
        );
        expect(sent.map((batch) => batch.length)).toEqual([200, 200, 50]);
        expect(sent.flat()).toEqual(entries);
    });

    it('names the refusal of a pin over the limit', () => {
        const atLimit = new LibraryRequestError(422, 'PinLimitReached', 'x');
        expect(pinErrorKey(atLimit)).toBe('pinLimit');
        expect(pinErrorKey(new Error('offline'))).toBe('pinFailed');
    });

    it('creates a shared folder with the organization scope, omitting a top-level parent', async () => {
        browserApiFetchMock.mockImplementation(async () =>
            json(201, { id: 'f1', name: 'X', path: '/X' }),
        );

        await knowledgeLibraryClient.createFolder('X', null);
        await knowledgeLibraryClient.createFolder('Y', 'f1');

        const bodies = browserApiFetchMock.mock.calls.map(([, init]) =>
            JSON.parse(String((init as RequestInit).body)),
        );
        expect(bodies).toEqual([
            { name: 'X', scope: 'organization' },
            { name: 'Y', scope: 'organization', parentId: 'f1' },
        ]);
    });

    it('renames and deletes a shared folder through the scope-marked folder route', async () => {
        browserApiFetchMock.mockImplementation(async () => json(200, {}));

        await knowledgeLibraryClient.renameFolder('f1', 'Runbooks');
        await knowledgeLibraryClient.deleteFolder('f1');

        expect(browserApiFetchMock.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
            ['/api/memory/files/folders/f1?scope=organization', 'PATCH'],
            ['/api/memory/files/folders/f1?scope=organization', 'DELETE'],
        ]);
    });

    it('turns an error response into a LibraryRequestError with the API code', async () => {
        browserApiFetchMock.mockResolvedValue(
            json(422, { status: 'error', code: 'FolderDepthLimit', message: 'Too deep' }),
        );

        const error = await knowledgeLibraryClient.createFolder('X', 'f5').catch((e) => e);

        expect(error).toBeInstanceOf(LibraryRequestError);
        expect(error).toMatchObject({ status: 422, code: 'FolderDepthLimit', message: 'Too deep' });
    });

    it('keeps a status-only message for a non-JSON error body', async () => {
        browserApiFetchMock.mockResolvedValue(new Response('gateway down', { status: 502 }));

        const error = await knowledgeLibraryClient.tree().catch((e) => e);

        expect(error).toMatchObject({ status: 502, code: null, message: 'HTTP 502' });
    });

    describe('exportMarkdown', () => {
        let click: ReturnType<typeof vi.fn<(this: HTMLAnchorElement) => void>>;

        beforeEach(() => {
            click = vi.fn<(this: HTMLAnchorElement) => void>();
            vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
                this: HTMLAnchorElement,
            ) {
                click.call(this);
            });
            URL.createObjectURL = vi.fn(() => 'blob:x');
            URL.revokeObjectURL = vi.fn();
        });

        afterEach(() => vi.restoreAllMocks());

        it('downloads under the filename the API chose', async () => {
            browserApiFetchMock.mockResolvedValue(
                new Response('# Voice', {
                    status: 200,
                    headers: { 'content-disposition': 'attachment; filename="voice.md"' },
                }),
            );
            let downloaded = '';
            click.mockImplementation(function (this: HTMLAnchorElement) {
                downloaded = this.download;
            });

            await knowledgeLibraryClient.exportMarkdown('doc-1', 'fallback.md');

            expect(browserApiFetchMock.mock.calls[0][0]).toBe(
                '/api/knowledge/documents/doc-1/export?format=md',
            );
            expect(click).toHaveBeenCalledTimes(1);
            expect(downloaded).toBe('voice.md');
        });

        it('throws on a failed export and starts no download', async () => {
            browserApiFetchMock.mockResolvedValue(json(404, { message: 'Document not found' }));

            await expect(knowledgeLibraryClient.exportMarkdown('doc-1')).rejects.toBeInstanceOf(
                LibraryRequestError,
            );
            expect(click).not.toHaveBeenCalled();
        });
    });
});

describe('exportArchive', () => {
    beforeEach(() => {
        browserApiFetchMock.mockReset();
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
        URL.createObjectURL = vi.fn(() => 'blob:x');
        URL.revokeObjectURL = vi.fn();
    });

    afterEach(() => vi.restoreAllMocks());

    it('asks for the documents and tells how many are missing from the file', async () => {
        browserApiFetchMock.mockResolvedValue(
            new Response('PK', { status: 200, headers: { 'x-export-missing': '2' } }),
        );

        const result = await knowledgeLibraryClient.exportArchive({ documentIds: ['a', 'b'] });

        const [url, init] = browserApiFetchMock.mock.calls[0];
        expect(url).toBe('/api/knowledge/documents/export');
        expect(init).toMatchObject({ method: 'POST', body: '{"documentIds":["a","b"]}' });
        expect(result).toEqual({ missingCount: 2 });
        expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    });

    it('starts no download when the API refuses', async () => {
        browserApiFetchMock.mockResolvedValue(json(422, { code: 'ExportTooManyDocuments' }));

        const refused = knowledgeLibraryClient.exportArchive({ folderId: 'playbooks' });

        await expect(refused).rejects.toMatchObject({ code: 'ExportTooManyDocuments' });
        expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    });
});

describe('downloadErrorKey', () => {
    it.each([
        ['ExportTooManyDocuments', 422, 'downloadTooMany'],
        ['ExportTooLarge', 422, 'downloadTooLarge'],
        ['ExportEmptyFolder', 422, 'downloadFolderEmpty'],
        ['ExportNothingReadable', 404, 'downloadNothing'],
        [null, 429, 'downloadTooOften'],
        [null, 500, 'downloadFailed'],
    ])('gives %s (%i) its own text', (code, status, key) => {
        expect(downloadErrorKey(new LibraryRequestError(status, code, 'refused'))).toBe(key);
    });

    it('treats a lost connection as a failed download', () => {
        expect(downloadErrorKey(new Error('offline'))).toBe('downloadFailed');
    });
});

describe('filenameFromDisposition', () => {
    it('takes the full name over its ASCII stand-in', () => {
        const header = `attachment; filename="_.zip"; filename*=UTF-8''%D0%9F%D0%BB%D0%B0%D0%BD.zip`;
        expect(filenameFromDisposition(header, 'x.zip')).toBe('План.zip');
    });

    it('reads quoted, bare and RFC 5987 filenames', () => {
        expect(filenameFromDisposition('attachment; filename="voice.md"', 'x.md')).toBe('voice.md');
        expect(filenameFromDisposition('attachment; filename=voice.md', 'x.md')).toBe('voice.md');
        expect(filenameFromDisposition("attachment; filename*=UTF-8''caf%C3%A9.md", 'x.md')).toBe(
            'café.md',
        );
    });

    it('drops the optional RFC 5987 language tag instead of keeping it in the name', () => {
        expect(filenameFromDisposition("attachment; filename*=UTF-8'en'caf%C3%A9.md", 'x.md')).toBe(
            'café.md',
        );
        expect(
            filenameFromDisposition("attachment; filename*=ISO-8859-1'de'gru%DFe.md", 'x.md'),
        ).toBe('gru%DFe.md');
    });

    it('strips path separators and falls back when the header is missing', () => {
        expect(filenameFromDisposition('attachment; filename="../../etc.md"', 'x.md')).toBe(
            '.._.._etc.md',
        );
        expect(filenameFromDisposition(null, 'fallback.md')).toBe('fallback.md');
    });
});

describe('folderErrorKey', () => {
    it.each([
        ['FolderDepthLimit', 422, 'folderDepthLimit'],
        ['FolderNameDuplicate', 409, 'folderNameDuplicate'],
        ['FolderCycle', 422, 'folderCycleRejected'],
        ['FolderLimitReached', 422, 'folderLimitReached'],
    ])('maps %s to its copy', (code, status, key) => {
        expect(folderErrorKey(new LibraryRequestError(status, code, 'x'))).toBe(key);
    });

    it('maps the uncoded refusals by status', () => {
        expect(folderErrorKey(new LibraryRequestError(409, null, 'exists'))).toBe(
            'folderNameDuplicate',
        );
        expect(folderErrorKey(new LibraryRequestError(403, null, 'no'))).toBe('noManageFolders');
        expect(
            folderErrorKey(new LibraryRequestError(400, null, 'Folder name must be 1-120')),
        ).toBe('folderNameLength');
    });

    it('falls back to the generic failure', () => {
        expect(folderErrorKey(new Error('offline'))).toBe('folderFailed');
        expect(folderErrorKey(new LibraryRequestError(500, null, 'boom'))).toBe('folderFailed');
    });
});
