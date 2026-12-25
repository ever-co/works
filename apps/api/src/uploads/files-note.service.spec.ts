import { FILES_NOTE_MAX_LENGTH, FilesNoteService, type NotedFile } from './files-note.service';

const OWNER = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const FILE: NotedFile = { stored: `${'a'.repeat(64)}.md`, name: 'voice.md', type: 'text/markdown' };
const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;

describe('FilesNoteService', () => {
    const service = new FilesNoteService();
    const environment = { ...process.env };

    beforeEach(() => {
        process.env.BETTER_AUTH_SECRET = 'a-secret-only-for-this-test';
    });

    afterEach(() => {
        process.env = { ...environment };
    });

    it('gives back what it signed, for one hour', () => {
        const { filesNote, expiresAt } = service.mint(OWNER, [FILE], NOW);

        expect(expiresAt).toBe(new Date(NOW + HOUR).toISOString());
        expect(service.verify(filesNote, NOW + HOUR - 1)).toMatchObject({
            owner: OWNER,
            files: [FILE],
        });
        expect(service.verify(filesNote, NOW + HOUR)).toBeNull();
    });

    it('refuses a note that names another account or file', () => {
        const { filesNote } = service.mint(OWNER, [FILE], NOW);
        const [body, mac] = filesNote.split('.');
        const note = JSON.parse(Buffer.from(body, 'base64url').toString());
        const changed = Buffer.from(JSON.stringify({ ...note, owner: 'someone-else' }));

        expect(service.verify(`${changed.toString('base64url')}.${mac}`, NOW)).toBeNull();
    });

    it.each(['', '.', 'a.b', 'a.b.c', 'x'.repeat(FILES_NOTE_MAX_LENGTH + 1)])(
        'refuses %.12s',
        (value) => {
            expect(service.verify(value, NOW)).toBeNull();
        },
    );

    it('refuses the note of a server with another secret', () => {
        const { filesNote } = service.mint(OWNER, [FILE], NOW);
        process.env.BETTER_AUTH_SECRET = 'another-secret-of-this-test';

        expect(service.verify(filesNote, NOW)).toBeNull();
    });

    it('signs and accepts nothing without a secret', () => {
        const { filesNote } = service.mint(OWNER, [FILE], NOW);
        delete process.env.BETTER_AUTH_SECRET;
        delete process.env.AUTH_SECRET;

        expect(() => service.mint(OWNER, [FILE], NOW)).toThrow('files_note_unavailable');
        expect(service.verify(filesNote, NOW)).toBeNull();
    });

    it('stays short enough with ten files and the longest names', () => {
        const type = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
        const files = Array.from({ length: 10 }, () => ({
            ...FILE,
            type,
            name: '\u540d'.repeat(120),
        }));

        const { filesNote } = service.mint(OWNER, files, NOW);

        expect(filesNote.length).toBeLessThanOrEqual(FILES_NOTE_MAX_LENGTH);
        expect(service.verify(filesNote, NOW)?.files).toHaveLength(10);
    });
});
