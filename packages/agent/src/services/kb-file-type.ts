import { bareType } from './kb-recording';

/** What a browser or a script sends when it does not know the file. */
const UNKNOWN_TYPES: ReadonlySet<string> = new Set([
    '',
    'application/octet-stream',
    'binary/octet-stream',
    'application/x-download',
    'application/zip',
    'application/x-zip-compressed',
]);

/** On a PC with an office suite the browser names the program that opens the file instead. */
const PROGRAM_TYPE_OF_ENDING: ReadonlyMap<string, string> = new Map([
    ['csv', 'application/vnd.ms-excel'],
    ['rtf', 'application/msword'],
]);

const TEXT_TYPE_OF_ENDING: ReadonlyMap<string, string> = new Map([
    ['md', 'text/markdown'],
    ['markdown', 'text/markdown'],
    ['txt', 'text/plain'],
    ['html', 'text/html'],
    ['htm', 'text/html'],
    ['csv', 'text/csv'],
    ['tsv', 'text/tab-separated-values'],
    ['json', 'application/json'],
    ['yaml', 'application/yaml'],
    ['yml', 'application/yaml'],
    ['xml', 'application/xml'],
    ['rtf', 'application/rtf'],
]);

const BINARY_TYPE_OF_ENDING: ReadonlyMap<string, string> = new Map([
    ['pdf', 'application/pdf'],
    ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ['xlsm', 'application/vnd.ms-excel.sheet.macroenabled.12'],
    ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    ['odt', 'application/vnd.oasis.opendocument.text'],
    ['ods', 'application/vnd.oasis.opendocument.spreadsheet'],
    ['odp', 'application/vnd.oasis.opendocument.presentation'],
    ['epub', 'application/epub+zip'],
    ['mp3', 'audio/mpeg'],
    ['m4a', 'audio/mp4'],
    ['wav', 'audio/wav'],
    ['ogg', 'audio/ogg'],
    ['oga', 'audio/ogg'],
    ['flac', 'audio/flac'],
    ['mp4', 'video/mp4'],
    ['m4v', 'video/mp4'],
    ['mov', 'video/quicktime'],
    ['webm', 'video/webm'],
    ['mkv', 'video/x-matroska'],
    ['avi', 'video/x-msvideo'],
]);

/** Enough of a file to tell text from anything else. */
const SAMPLE_BYTES = 8_192;

export interface SentFile {
    readonly mimeType: string;
    readonly originalFilename: string;
    readonly buffer?: Buffer;
}

/**
 * The type a file is read by: the one it was sent with, or the one its ending
 * stands for when it was sent with none that says anything.
 */
export function fileTypeOf(file: SentFile): string {
    const ending = file.originalFilename.split('.').at(-1)?.toLowerCase() ?? '';
    const sent = bareType(file.mimeType);
    const isUnknown = UNKNOWN_TYPES.has(sent) || PROGRAM_TYPE_OF_ENDING.get(ending) === sent;
    if (!isUnknown) return file.mimeType;

    const textType = TEXT_TYPE_OF_ENDING.get(ending);
    if (textType && !isBinary(file.buffer)) return textType;
    return BINARY_TYPE_OF_ENDING.get(ending) ?? file.mimeType;
}

export function withFileType<File extends SentFile>(file: File): File {
    return { ...file, mimeType: fileTypeOf(file) };
}

function isBinary(buffer: Buffer | undefined): boolean {
    return buffer?.subarray(0, SAMPLE_BYTES).includes(0) ?? false;
}
