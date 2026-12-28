import type { KbRecordingProblem } from '@ever-works/contracts';
import type { WorkKnowledgeUpload } from '../entities/work-knowledge-upload.entity';
import { config } from '../config';

/** The most one transcription call takes. */
export const RECORDING_MAX_BYTES = 25 * 1024 * 1024;

/** File endings a speech-to-text provider reads as they are. It goes by the ending, not by the type. */
const READABLE_ENDINGS: ReadonlySet<string> = new Set([
    'mp3',
    'mpga',
    'mpeg',
    'mp4',
    'm4a',
    'wav',
    'webm',
    'ogg',
    'oga',
    'flac',
]);

const READABLE_ENDING_OF_TYPE: Readonly<Record<string, string>> = {
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'm4a',
    'audio/m4a': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/wav': 'wav',
    'audio/wave': 'wav',
    'audio/x-wav': 'wav',
    'audio/webm': 'webm',
    'audio/ogg': 'ogg',
    'audio/flac': 'flac',
    'audio/x-flac': 'flac',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
};

/** What the row of a recording says when no text came out of it. The web app translates the problem instead. */
export const RECORDING_PROBLEM_TEXT: Readonly<Record<KbRecordingProblem, string>> = {
    'no-provider':
        'No AI provider that can turn speech into text is set up. Set one up under Plugins, then retry.',
    'too-large':
        'The recording is too large: at most 25 MB can be turned into text at once. Cut it into shorter parts and upload each of them.',
    'no-converter':
        'This recording needs a conversion that this installation does not offer. Upload it as MP3, M4A, WAV or MP4 with at most 25 MB.',
    'no-sound': 'No sound was found in this file, so there is nothing to turn into text.',
    'no-speech': 'No speech was heard in this recording.',
    failed: 'The recording could not be turned into text. Retry, and if it fails again, check the AI provider under Plugins.',
};

/** What is sent to the provider: the converted sound when there is one, else the file as it was uploaded. */
export interface RecordingSource {
    readonly storagePath: string;
    readonly mimeType: string;
    readonly bytes: number;
}

export function bareType(mimeType: string): string {
    return mimeType.split(';')[0].trim().toLowerCase();
}

/** The kind of a recording, or null when the file is none. */
export function recordingKindOf(mimeType: string): 'video' | 'audio' | null {
    const bare = bareType(mimeType);
    if (bare.startsWith('video/')) return 'video';
    if (bare.startsWith('audio/')) return 'audio';
    return null;
}

/** A name whose ending tells the provider what the bytes are. */
export function recordingFilename(filename: string, mimeType: string): string {
    if (READABLE_ENDINGS.has(endingOf(filename))) return filename;
    const ending = READABLE_ENDING_OF_TYPE[bareType(mimeType)];
    if (!ending) return filename;
    return `${nameWithoutEnding(filename)}.${ending}`;
}

/** The name the converted sound of `filename` goes by. */
export function convertedFilename(filename: string, mimeType: string): string {
    const ending = READABLE_ENDING_OF_TYPE[bareType(mimeType)] ?? 'mp3';
    return `${nameWithoutEnding(filename)}.${ending}`;
}

/**
 * Whether ffmpeg has to run before the provider can read the recording. Never when an
 * operator switched the conversion off: the provider then gets the file as it is.
 */
export function needsConversion(file: {
    readonly filename: string;
    readonly mimeType: string;
    readonly bytes: number;
}): boolean {
    if (!config.kb.isMediaNormalizeEnabled()) return false;
    const ending = endingOf(recordingFilename(file.filename, file.mimeType));
    const isReadable = READABLE_ENDINGS.has(ending);
    const isSmallEnough = file.bytes <= RECORDING_MAX_BYTES;
    return !isReadable || !isSmallEnough;
}

export function recordingSourceOf(upload: WorkKnowledgeUpload): RecordingSource {
    const converted = upload.metadata ?? {};
    const { normalizedStoragePath, normalizedMimeType, normalizedBytes } = converted;
    const isConverted = typeof normalizedStoragePath === 'string';
    if (!isConverted) {
        // A bigint column: PostgreSQL answers it as text.
        return {
            storagePath: upload.storagePath,
            mimeType: upload.mimeType,
            bytes: Number(upload.fileSize),
        };
    }
    return {
        storagePath: normalizedStoragePath,
        mimeType: typeof normalizedMimeType === 'string' ? normalizedMimeType : 'audio/mpeg',
        bytes: typeof normalizedBytes === 'number' ? normalizedBytes : 0,
    };
}

/** The upload's metadata without the problem an earlier try left there. */
export function withoutRecordingProblem(
    metadata: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
    if (!metadata) return null;
    const rest = { ...metadata };
    delete rest.recordingProblem;
    return rest;
}

function endingOf(filename: string): string {
    const dot = filename.lastIndexOf('.');
    if (dot < 0) return '';
    return filename.slice(dot + 1).toLowerCase();
}

function nameWithoutEnding(filename: string): string {
    const dot = filename.lastIndexOf('.');
    if (dot <= 0) return filename || 'recording';
    return filename.slice(0, dot);
}
