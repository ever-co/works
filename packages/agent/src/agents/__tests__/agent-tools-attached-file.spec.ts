import { NotFoundException } from '@nestjs/common';
import {
    ATTACHED_FILE_MAX_BYTES,
    ATTACHED_FILE_PART_CHARS,
    createGetAttachedFileTool,
    type AttachedFileChoice,
    type AttachedFileText,
    type OpenableFile,
} from '../agent-tools-attached-file';

const RUN = { agentId: 'agent-1', userId: 'person-1', workId: 'work-1', taskId: 'task-1' };

const openable = (id: string, filename: string, text: string | null): OpenableFile => ({
    id,
    filename,
    mimeType: 'application/pdf',
    sizeBytes: 2048,
    readText: jest.fn().mockResolvedValue(text),
});

describe('getAttachedFile', () => {
    const filesOf = jest.fn();
    const tool = createGetAttachedFileTool({ filesOf, standingFilesOf: jest.fn() }, RUN);

    beforeEach(() => {
        filesOf.mockReset().mockResolvedValue([]);
    });

    it('reads a file by the name the prompt shows', async () => {
        const prices = openable('row-1', 'prices\n2027.pdf', 'Basic 10, Team 25');
        filesOf.mockResolvedValue([openable('row-2', 'notes.txt', 'other'), prices]);

        const answer = await tool.invoke({ file: 'prices 2027.pdf' });

        expect(answer).toEqual({ file: 'prices 2027.pdf', text: 'Basic 10, Team 25' });
        expect(filesOf).toHaveBeenCalledWith(RUN);
    });

    it('names the files when none is asked for, or an unknown one', async () => {
        const secret = openable('row-1', 'prices.pdf', 'Basic 10');
        filesOf.mockResolvedValue([secret]);

        const all = (await tool.invoke({})) as AttachedFileChoice;
        const unknown = (await tool.invoke({ file: 'salaries.pdf' })) as AttachedFileChoice;

        const row = { id: 'row-1', name: 'prices.pdf', type: 'application/pdf', sizeBytes: 2048 };
        expect(all.files).toEqual([row]);
        expect(unknown.files).toEqual([row]);
        expect(unknown.message).toContain('There is no file "salaries.pdf" in this run.');
        expect(secret.readText).not.toHaveBeenCalled();
    });

    it('asks which one when two files share a name, and then takes the id', async () => {
        filesOf.mockResolvedValue([
            openable('row-1', 'offer.pdf', 'first'),
            openable('row-2', 'offer.pdf', 'second'),
        ]);

        const choice = (await tool.invoke({ file: 'offer.pdf' })) as AttachedFileChoice;
        const second = await tool.invoke({ file: 'row-2' });

        expect(choice.files.map((file) => file.id)).toEqual(['row-1', 'row-2']);
        expect(second).toEqual({ file: 'offer.pdf', text: 'second' });
    });

    it('gives a long file in parts that lose nothing', async () => {
        const text = `${'a'.repeat(ATTACHED_FILE_PART_CHARS - 1)}\u{1F600}${'b'.repeat(50)}`;
        filesOf.mockResolvedValue([openable('row-1', 'contract.pdf', text)]);

        const first = (await tool.invoke({ file: 'contract.pdf' })) as AttachedFileText;
        const last = (await tool.invoke({ file: 'contract.pdf', part: 2 })) as AttachedFileText;
        const beyond = await tool.invoke({ file: 'contract.pdf', part: 3 });

        expect(first.note).toBe(
            'This is part 1 of 2. Call getAttachedFile with part 2 to read on.',
        );
        expect(last.note).toBe('This is part 2 of 2.');
        expect(first.text + last.text).toBe(text);
        expect(last.text.startsWith('\u{1F600}')).toBe(true);
        expect(beyond).toEqual({
            error: 'The file "contract.pdf" has 2 part(s), so there is no part 3.',
        });
    });

    it('says in plain words why a file was not read', async () => {
        const picture = openable('row-1', 'logo.png', null);
        const film = openable('row-2', 'film.pdf', 'never read');
        film.sizeBytes = ATTACHED_FILE_MAX_BYTES + 1;
        filesOf.mockResolvedValue([picture, film]);

        const noText = await tool.invoke({ file: 'logo.png' });
        const tooLarge = await tool.invoke({ file: 'film.pdf' });

        expect(noText).toEqual({ error: expect.stringContaining('no text could be taken') });
        expect(tooLarge).toEqual({
            error: 'The file "film.pdf" is larger than 25 MB, so it was not read.',
        });
        expect(film.readText).not.toHaveBeenCalled();
    });

    it('never says what went wrong inside', async () => {
        filesOf.mockRejectedValueOnce(new NotFoundException('Task task-1 not found.'));
        const hidden = await tool.invoke({ file: 'prices.pdf' });
        filesOf.mockRejectedValueOnce(new Error('connect 10.0.0.7:9000'));
        const broken = await tool.invoke({ file: 'prices.pdf' });

        expect(hidden).toEqual({ error: expect.stringContaining('has no access to it') });
        expect(broken).toEqual({ error: expect.stringContaining('could not be read just now') });
        expect(JSON.stringify([hidden, broken])).not.toMatch(/task-1|10\.0\.0\.7/);
    });

    it('opens nothing without files or without the connection to them', async () => {
        const unbound = createGetAttachedFileTool(undefined, RUN);

        expect(await tool.invoke({})).toEqual({ error: 'There are no files to open in this run.' });
        expect(await unbound.invoke({})).toEqual({
            error: 'Files are not connected here, so nothing was read.',
        });
    });
});
