jest.mock('@ever-works/agent/services', () => ({ KnowledgeBaseService: class {} }));

import { StartFilesService } from './start-files.service';

const TARGET = { workId: 'work-1', userId: 'guest' };
const FILES = ['voice.md', 'prices.csv', 'logo.png', 'terms.pdf'].map((name) => ({
    stored: `stored-${name}`,
    name,
    type: 'text/plain',
}));

function make(note: unknown = { owner: 'visitor', files: FILES }) {
    const notes = { verify: jest.fn(() => note) };
    const uploads = {
        readCheckedUpload: jest.fn(async (_owner: string, stored: string) => Buffer.from(stored)),
    };
    const knowledgeBase = {
        createUpload: jest.fn(async ({ file }: { file: { originalFilename: string } }) => ({
            upload: { extractedDocumentId: null },
            document: { id: `doc-${file.originalFilename}` } as { id: string } | null,
        })),
    };
    const service = new StartFilesService(notes as never, uploads as never, knowledgeBase as never);
    return { service, uploads, knowledgeBase };
}

describe('StartFilesService', () => {
    it("puts the visitor's files into the Knowledge Base of the new Work", async () => {
        const { service, uploads, knowledgeBase } = make();

        const outcome = await service.addTo(TARGET, 'note');

        expect(outcome.answer).toEqual({ added: 4, left: [] });
        expect(outcome.documentIds.sort()).toEqual(FILES.map(({ name }) => `doc-${name}`).sort());
        expect(uploads.readCheckedUpload).toHaveBeenCalledWith(
            'visitor',
            'stored-voice.md',
            'text/plain',
        );
        expect(knowledgeBase.createUpload).toHaveBeenCalledWith({
            ...TARGET,
            file: {
                buffer: Buffer.from('stored-voice.md'),
                originalFilename: 'voice.md',
                mimeType: 'text/plain',
                size: 15,
            },
        });
    });

    it('goes on after a file that cannot be read, and names it', async () => {
        const { service, uploads } = make();
        uploads.readCheckedUpload.mockRejectedValueOnce(new Error('Upload not found'));

        const { answer } = await service.addTo(TARGET, 'note');

        expect(answer).toEqual({ added: 3, left: ['voice.md'] });
    });

    it('finds the text again when a repeated start brings the same file', async () => {
        const { service, knowledgeBase } = make({ owner: 'visitor', files: [FILES[0]] });
        knowledgeBase.createUpload.mockResolvedValueOnce({
            upload: { extractedDocumentId: 'doc-before' as never },
            document: null,
        });

        const { documentIds } = await service.addTo(TARGET, 'note');

        expect(documentIds).toEqual(['doc-before']);
    });

    it('starts without files when the note is refused', async () => {
        const { service, uploads } = make(null);

        const outcome = await service.addTo(TARGET, 'note');

        expect(outcome).toEqual({ answer: { added: 0, left: [] }, documentIds: [] });
        expect(uploads.readCheckedUpload).not.toHaveBeenCalled();
    });

    it('does not let slow files hold up the start', async () => {
        jest.useFakeTimers();
        const { service, uploads } = make();
        uploads.readCheckedUpload.mockImplementation(() => new Promise(() => undefined));

        const outcome = service.addTo(TARGET, 'note');
        await jest.advanceTimersByTimeAsync(25_000);

        const { answer } = await outcome;
        expect(answer.added).toBe(0);
        expect(answer.left).toHaveLength(FILES.length);
        jest.useRealTimers();
    });
});
