import JSZip from 'jszip';
import {
    archiveFolders,
    archiveName,
    archivePaths,
    archiveSize,
    buildKbArchive,
    renderMissingDocuments,
    type KbArchiveFile,
} from '../kb-archive-export';

const CHANGED = new Date('2026-09-01T06:04:00Z');

function file(filename: string, folders: string[] = [], content = 'text'): KbArchiveFile {
    return { filename, folders, content, changedAt: CHANGED };
}

describe('archive names', () => {
    it('keeps the letters of every language and drops what a file system refuses', () => {
        expect(archiveFolders('/Подборка/Q3: plans?')).toEqual(['Подборка', 'Q3- plans-']);
        expect(archiveFolders(null)).toEqual([]);
    });

    it.each([
        ['..', 'unnamed'],
        ['.', 'unnamed'],
        ['..\\..\\etc', '..-..-etc'],
        ['C:', 'C-'],
        ['notes. ', 'notes'],
        ['nul', 'nul_'],
    ])('turns %j into one plain directory', (name, expected) => {
        expect(archiveName(name)).toBe(expected);
    });

    it('numbers equal names of one folder, and leaves other folders alone', () => {
        const paths = archivePaths([
            file('voice.md', ['Playbooks']),
            file('voice.md', ['Playbooks']),
            file('Voice.md', ['Playbooks']),
            file('voice.md'),
        ]);
        expect(paths).toEqual([
            'Playbooks/voice.md',
            'Playbooks/voice-2.md',
            'Playbooks/Voice-3.md',
            'voice.md',
        ]);
    });

    it('never gives a file the name of a folder', () => {
        const paths = archivePaths([file('voice.md'), file('tone.md', ['voice.md'])]);
        expect(paths).toEqual(['voice-2.md', 'voice.md/tone.md']);
    });
});

describe('buildKbArchive', () => {
    it('writes each document into its folder and no MISSING.txt when nothing is missing', async () => {
        const buffer = await buildKbArchive(
            [file('voice.md', ['Playbooks', 'Support'], '# Голос\n')],
            [],
        );
        const zip = await JSZip.loadAsync(buffer);
        expect(await zip.file('Playbooks/Support/voice.md')?.async('string')).toBe('# Голос\n');
        expect(zip.file('MISSING.txt')).toBeNull();
    });

    it('names every document that is not in the archive', async () => {
        const buffer = await buildKbArchive(
            [file('voice.md')],
            [
                { name: 'Refund\npolicy', reason: 'noAccess' },
                { name: 'Price list', reason: 'unreadable' },
                { name: 'doc-9', reason: 'deleted' },
            ],
        );
        const zip = await JSZip.loadAsync(buffer);
        const text = await zip.file('MISSING.txt')?.async('string');
        expect(text).toContain('- Refund policy: you do not have access to its Work\n');
        expect(text).toContain('- Price list: its text could not be read\n');
        expect(text).toContain('- doc-9: it no longer exists\n');
    });
});

it('counts bytes, not characters', () => {
    expect(archiveSize([file('a.md', [], 'é'), file('b.md', [], 'ab')])).toBe(4);
});

it('renders the list as plain lines', () => {
    expect(renderMissingDocuments([{ name: 'Tone', reason: 'deleted' }])).toBe(
        'These documents are not in this download:\n\n- Tone: it no longer exists\n',
    );
});
