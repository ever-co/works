import { Readable } from 'node:stream';
import { readObjectWithin } from './read-object-within';

function streaming(stream: Readable, size?: number) {
    return {
        getObject: jest.fn(),
        getObjectStream: jest.fn().mockResolvedValue({ stream, size, mimeType: 'text/plain' }),
    };
}

describe('readObjectWithin', () => {
    it('reads a stream that fits', async () => {
        const storage = streaming(Readable.from([Buffer.from('two '), Buffer.from('parts')]), 9);

        const buffer = await readObjectWithin(storage, 'k', 9);

        expect(buffer.toString()).toBe('two parts');
        expect(storage.getObject).not.toHaveBeenCalled();
    });

    it('refuses an object of 2 GB without reading any of it', async () => {
        const read = jest.fn();
        const stream = new Readable({ read });

        await expect(
            readObjectWithin(streaming(stream, 2 * 1024 ** 3), 'k', 25),
        ).rejects.toMatchObject({ response: { code: 'FileTooLarge' } });
        expect(read).not.toHaveBeenCalled();
        expect(stream.destroyed).toBe(true);
    });

    it('stops reading at the limit when the storage does not know the size', async () => {
        const stream = Readable.from(Array.from({ length: 100 }, () => Buffer.alloc(10)));

        await expect(readObjectWithin(streaming(stream), 'k', 25)).rejects.toThrow('25 byte cap');
        expect(stream.destroyed).toBe(true);
    });

    it('checks the size afterwards for a storage without streams', async () => {
        const getObject = jest.fn().mockResolvedValue({ buffer: Buffer.alloc(26), mimeType: '' });

        await expect(readObjectWithin({ getObject }, 'k', 25)).rejects.toThrow('25 byte cap');
        await expect(readObjectWithin({ getObject }, 'k', 26)).resolves.toHaveLength(26);
    });
});
