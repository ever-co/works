import { Logger } from '@nestjs/common';
import type { KnowledgeBaseBufferExtractorService } from '../services/knowledge-base-buffer-extractor.service';
import type { AttachedFile } from '../utils/attached-files';
import { isTextLikeMime } from './agent-tools-skill-file';

export type FileTextExtractor = Pick<KnowledgeBaseBufferExtractorService, 'extract' | 'supports'>;

const logger = new Logger('AttachedFileText');

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const POWERPOINT = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/** For a file a browser sent as "application/octet-stream", as it does with a .md file. */
const TYPE_BY_EXTENSION: ReadonlyMap<string, string> = new Map([
    ['md', 'text/markdown'],
    ['markdown', 'text/markdown'],
    ['txt', 'text/plain'],
    ['log', 'text/plain'],
    ['csv', 'text/csv'],
    ['tsv', 'text/tab-separated-values'],
    ['html', 'text/html'],
    ['htm', 'text/html'],
    ['json', 'application/json'],
    ['yaml', 'application/yaml'],
    ['yml', 'application/yaml'],
    ['xml', 'application/xml'],
    ['pdf', 'application/pdf'],
    ['docx', WORD],
    ['xlsx', EXCEL],
    ['pptx', POWERPOINT],
]);

function typeByName(filename: string | null | undefined): string | null {
    const match = /\.([a-z0-9]+)$/i.exec(filename?.trim() ?? '');
    if (!match) return null;
    return TYPE_BY_EXTENSION.get(match[1].toLowerCase()) ?? null;
}

/** The type to read a file as, or null for a file that holds no text, like a picture. */
function readableTypeOf(extractor: FileTextExtractor, file: AttachedFile): string | null {
    const stored = (file.mimeType ?? '').trim().toLowerCase();
    if (extractor.supports(stored)) return stored;
    if (isTextLikeMime(stored)) return stored;
    const isMedia = /^(image|audio|video)\//.test(stored);
    if (isMedia) return null;
    return typeByName(file.filename);
}

async function extractText(
    extractor: FileTextExtractor,
    bytes: Buffer,
    type: string,
): Promise<string | null> {
    if (extractor.supports(type)) {
        const extracted = await extractor.extract(bytes, type);
        return extracted?.markdown ?? null;
    }
    // Throws for bytes that are not text, whatever their type says.
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/**
 * The text of a file, or null when none can be taken from it: a picture, a scan, a damaged file.
 * Throws only when `readBytes` does.
 */
export async function readFileText(
    extractor: FileTextExtractor,
    file: AttachedFile,
    readBytes: () => Promise<Buffer>,
): Promise<string | null> {
    const type = readableTypeOf(extractor, file);
    if (!type) return null;

    const bytes = await readBytes();
    try {
        return await extractText(extractor, bytes, type);
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        logger.warn(`No text could be taken from a ${type} file: ${reason}`);
        return null;
    }
}
