import { PayloadTooLargeException } from '@nestjs/common';
import type { Readable } from 'node:stream';

/** The raw body of a request no body parser took, refused as soon as it passes `maxBytes`. */
export async function readBodyWithin(request: Readable, maxBytes: number): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let received = 0;
    for await (const chunk of request) {
        const bytes = Buffer.from(chunk);
        received += bytes.length;
        if (received > maxBytes) {
            throw new PayloadTooLargeException(`At most ${maxBytes} bytes are accepted`);
        }
        chunks.push(bytes);
    }
    return Buffer.concat(chunks);
}
