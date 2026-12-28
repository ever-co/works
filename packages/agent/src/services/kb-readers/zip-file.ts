import JSZip from 'jszip';

export interface ZipLimits {
    /** Of everything read from the file, unpacked. */
    readonly unpackedBytes: number;
    readonly files: number;
}

/** Far above any document of text, far below what a machine has as memory. */
export const DOCUMENT_ZIP_LIMITS: ZipLimits = { unpackedBytes: 100 * 1024 * 1024, files: 10_000 };

/** A zip whose files are unpacked one by one, and only until the limit is reached. */
export class ZipFile {
    private unpackedBytes = 0;

    private constructor(
        private readonly zip: JSZip,
        private readonly limits: ZipLimits,
    ) {}

    static async open(buffer: Buffer, limits: ZipLimits = DOCUMENT_ZIP_LIMITS): Promise<ZipFile> {
        const zip = await JSZip.loadAsync(buffer);
        const files = Object.keys(zip.files).length;
        if (files > limits.files) throw new Error(`the file holds more than ${limits.files} files`);
        return new ZipFile(zip, limits);
    }

    /** The text of one file in the zip, or null when there is none of that name. */
    async text(name: string): Promise<string | null> {
        const entry = this.zip.file(name);
        if (!entry) return null;
        const bytes = await this.unpack(entry);
        return bytes.toString('utf-8');
    }

    private unpack(entry: JSZip.JSZipObject): Promise<Buffer> {
        return new Promise((resolve, reject) => {
            const chunks: Buffer[] = [];
            const stream = entry.nodeStream();
            stream.on('data', (chunk: Buffer) => {
                this.unpackedBytes += chunk.length;
                if (this.unpackedBytes > this.limits.unpackedBytes) {
                    stream.pause();
                    chunks.length = 0;
                    reject(new Error('the file is too large once it is unpacked'));
                    return;
                }
                chunks.push(chunk);
            });
            stream.on('error', reject);
            stream.on('end', () => resolve(Buffer.concat(chunks)));
        });
    }
}
