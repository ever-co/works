import { fileTypeOf } from './kb-file-type';
import { KnowledgeBaseBufferExtractorService } from './knowledge-base-buffer-extractor.service';
import { recordingKindOf } from './kb-recording';

const UNKNOWN = 'application/octet-stream';

describe('fileTypeOf', () => {
    const extractor = new KnowledgeBaseBufferExtractorService();

    it.each([
        'md markdown txt html htm csv tsv json yaml yml xml rtf pdf docx xlsx xlsm pptx odt ods odp epub',
        'mp3 m4a wav ogg oga flac mp4 m4v mov webm mkv avi',
    ])('goes by the ending when the type is unknown: %s', (endings) => {
        for (const ending of endings.split(' ')) {
            const type = fileTypeOf({ mimeType: UNKNOWN, originalFilename: `Price.${ending}` });
            const isRead = extractor.supports(type) || recordingKindOf(type) !== null;
            expect([ending, isRead]).toEqual([ending, true]);
        }
    });

    it.each([
        ['prices.CSV', 'application/vnd.ms-excel', 'text/csv'],
        ['letter.rtf', 'application/msword', 'application/rtf'],
        ['notes.md', '', 'text/markdown'],
        ['prices.ods', 'application/zip', 'application/vnd.oasis.opendocument.spreadsheet'],
        // What the sender knows stays.
        ['prices.xls', 'application/vnd.ms-excel', 'application/vnd.ms-excel'],
        ['photo.txt', 'image/png', 'image/png'],
        ['notes.md', 'text/plain; charset=utf-8', 'text/plain; charset=utf-8'],
        ['opaque.bin', UNKNOWN, UNKNOWN],
        ['constructor', UNKNOWN, UNKNOWN],
    ])('reads %s sent as "%s" as %s', (originalFilename, mimeType, type) => {
        expect(fileTypeOf({ mimeType, originalFilename })).toBe(type);
    });

    it('does not take a program for text because of its name', () => {
        const buffer = Buffer.from([77, 90, 0, 3]);
        expect(fileTypeOf({ mimeType: UNKNOWN, originalFilename: 'setup.txt', buffer })).toBe(
            UNKNOWN,
        );
    });
});
