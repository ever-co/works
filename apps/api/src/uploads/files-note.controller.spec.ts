jest.mock('../auth/decorators/user.decorator', () => ({ CurrentUser: () => () => undefined }));

import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CreateFilesNoteDto } from './dto/create-files-note.dto';
import { FilesNoteController } from './files-note.controller';

const AUTH = { userId: 'visitor' } as never;

function make() {
    const uploads = {
        ownUploadFilename: jest.fn(async (userId: string, uploadId: string) => {
            const isOwn = uploadId.startsWith(`${userId}/`);
            return isOwn ? uploadId.slice(userId.length + 1) : null;
        }),
        acceptsSaveFileMime: jest.fn((type: string) => type === 'text/markdown'),
    };
    const notes = { mint: jest.fn(() => ({ filesNote: 'signed', expiresAt: 'later' })) };
    return { notes, controller: new FilesNoteController(uploads as never, notes as never) };
}

describe('POST /api/uploads/files-note', () => {
    it('signs the own files and names the others', async () => {
        const { controller, notes } = make();

        const answer = await controller.create(AUTH, {
            files: [
                { uploadId: 'visitor/a.md', name: 'voice.md' },
                { uploadId: 'someone/b.md', name: 'not mine.md' },
                { uploadId: 'visitor/c', name: 'setup.exe', mimeType: 'application/x-msdownload' },
            ],
        });

        expect(notes.mint).toHaveBeenCalledWith('visitor', [
            { stored: 'a.md', name: 'voice.md', type: 'text/markdown' },
        ]);
        expect(answer).toEqual({
            filesNote: 'signed',
            expiresAt: 'later',
            left: ['not mine.md', 'setup.exe'],
        });
    });

    it('gives no note when no file is left to sign', async () => {
        const { controller, notes } = make();

        const answer = await controller.create(AUTH, {
            files: [{ uploadId: 'someone/b.md', name: 'b.md' }],
        });

        expect(answer).toEqual({ filesNote: null, expiresAt: null, left: ['b.md'] });
        expect(notes.mint).not.toHaveBeenCalled();
    });

    it.each([0, 11])('refuses a request with %i files', async (count) => {
        const files = Array.from({ length: count }, () => ({ uploadId: 'a/b.md', name: 'b.md' }));

        const errors = await validate(plainToInstance(CreateFilesNoteDto, { files }));

        expect(errors.map((error) => error.property)).toEqual(['files']);
    });
});
