import { BadRequestException } from '@nestjs/common';
import type { IStoragePlugin } from '@ever-works/plugin';

/**
 * Reads a stored object, and refuses one larger than `maxBytes` before it is in memory wherever
 * the storage can stream it.
 */
export async function readObjectWithin(
    storage: Pick<IStoragePlugin, 'getObject' | 'getObjectStream'>,
    key: string,
    maxBytes: number,
): Promise<Buffer> {
    if (!storage.getObjectStream) {
        const { buffer } = await storage.getObject(key);
        assertWithin(buffer.length, maxBytes);
        return buffer;
    }
    const { stream, size } = await storage.getObjectStream(key);
    try {
        assertWithin(size ?? 0, maxBytes);
        const chunks: Buffer[] = [];
        let received = 0;
        for await (const chunk of stream) {
            received += chunk.length;
            assertWithin(received, maxBytes);
            chunks.push(Buffer.from(chunk));
        }
        return Buffer.concat(chunks);
    } finally {
        stream.destroy();
    }
}

function assertWithin(size: number, maxBytes: number): void {
    if (size > maxBytes) {
        throw new BadRequestException({
            status: 'error',
            code: 'FileTooLarge',
            message: `File exceeds ${maxBytes} byte cap`,
        });
    }
}
