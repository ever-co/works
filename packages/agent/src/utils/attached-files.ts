import { fenceUntrusted, neutralizeUntrustedLine, untrustedPreamble } from './untrusted-content';

/** What a prompt says about a file a person attached. */
export interface AttachedFile {
    filename?: string | null;
    mimeType?: string | null;
    sizeBytes?: number | null;
}

const MAX_NAME_CHARS = 120;
const MAX_TYPE_CHARS = 127;
const MAX_LISTED_FILES = 25;

/** Where the files hang. */
const PLACE_LEADS = {
    message: 'The files below were sent with this message.',
    task: 'The files below belong to this Task.',
    taskAbove: 'The files below come from the Task above: this Task is a part of it.',
    mission: 'The files below belong to the Mission of this Task.',
    idea: 'The files below belong to the Idea of this Task.',
    agentMission: 'The files below belong to the Mission you work for.',
    agentIdea: 'The files below belong to the Idea you work for.',
    agent: 'The files below are on your own page: a person gave them to you for all of your work.',
} as const;

export type FilePlace = keyof typeof PLACE_LEADS;

const ACCESS_LEADS = {
    tool:
        'You have the name, type and size of each. Open the ones you need with the getAttachedFile ' +
        'tool. Without that tool, say which content you need.',
    /** A run on the computer of a person, which has no such tool. */
    none:
        'You cannot open them: you have the name, type and size of each, not its content. When you ' +
        'need the content, say so.',
} as const;

function fileLine(file: AttachedFile): string {
    const name = neutralizeUntrustedLine(file.filename, { maxChars: MAX_NAME_CHARS });
    const type = neutralizeUntrustedLine(file.mimeType, { maxChars: MAX_TYPE_CHARS });
    const details: string[] = [];
    if (type) details.push(type);
    if (typeof file.sizeBytes === 'number') details.push(`${file.sizeBytes} bytes`);

    const shownName = name || 'a file without a name';
    if (details.length === 0) return `- ${shownName}`;
    return `- ${shownName} (${details.join(', ')})`;
}

/** One line per file, each name flattened and cut. Empty without files. */
export function attachedFileLines(files: readonly AttachedFile[] | null | undefined): string[] {
    if (!files) return [];
    const lines = files.slice(0, MAX_LISTED_FILES).map(fileLine);
    const left = files.length - lines.length;
    if (left > 0) lines.push(`- and ${left} more`);
    return lines;
}

/**
 * The files a run may need, as a block of its own for each place they hang on. A name is text from
 * a person and may come from anywhere, so it never stands inside the message or the brief the
 * Agent acts on.
 */
export function attachedFilesBlock(
    files: readonly AttachedFile[] | null | undefined,
    place: FilePlace = 'message',
    access: keyof typeof ACCESS_LEADS = 'tool',
): string | null {
    const lines = attachedFileLines(files);
    if (lines.length === 0) return null;
    const namesAreData = untrustedPreamble('the names of these files');
    return fenceUntrusted('attached_files', lines.join('\n'), {
        preamble: `${PLACE_LEADS[place]} ${ACCESS_LEADS[access]} ${namesAreData}`,
    });
}
