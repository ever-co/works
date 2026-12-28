import { KnowledgeBaseBufferExtractorService } from '../../services/knowledge-base-buffer-extractor.service';
import { readFileText } from '../attached-file-text';

describe('readFileText', () => {
    const extractor = new KnowledgeBaseBufferExtractorService();
    const read = (mimeType: string | null, filename: string, content: string | Buffer) =>
        readFileText(extractor, { mimeType, filename }, async () => Buffer.from(content));

    it('reads what the Knowledge base reads', async () => {
        expect(await read('text/csv', 'prices.csv', 'plan,price\nBasic,10')).toContain('Basic');
    });

    it('reads other text, like JSON', async () => {
        expect(await read('application/json', 'prices.json', '{"basic":10}')).toBe('{"basic":10}');
    });

    it('goes by the name when the browser sent no useful type', async () => {
        expect(await read('application/octet-stream', 'notes.md', '# Notes')).toBe('# Notes');
        expect(await read(null, 'prices.JSON', '{}')).toBe('{}');
        expect(await read('application/octet-stream', 'tool.exe', 'MZ')).toBeNull();
    });

    it('takes no text from a picture, whatever its name says', async () => {
        const readBytes = jest.fn();

        const text = await readFileText(
            extractor,
            { mimeType: 'image/png', filename: 'notes.txt' },
            readBytes,
        );

        expect(text).toBeNull();
        expect(readBytes).not.toHaveBeenCalled();
    });

    it('takes no text from bytes that are none, and from a damaged document', async () => {
        const bytes = Buffer.from([0xff, 0xfe, 0x00, 0xd8]);

        expect(await read('application/json', 'prices.json', bytes)).toBeNull();
        expect(await read('application/pdf', 'prices.pdf', 'no pdf at all')).toBeNull();
    });

    it('passes on that the storage failed', async () => {
        const reading = readFileText(
            extractor,
            { mimeType: 'text/plain', filename: 'a.txt' },
            async () => {
                throw new Error('storage is down');
            },
        );

        await expect(reading).rejects.toThrow('storage is down');
    });
});
