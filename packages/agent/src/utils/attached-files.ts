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

const FILES_LEADS = {
    message:
        'The files below were sent with this message. You have the name, type and size of each. Open ' +
        'the ones you need with the getAttachedFile tool. Without that tool, ask for the content you need.',
    task:
        'The files below belong to this Task. You have the name, type and size of each. Open the ones ' +
        'you need with the getAttachedFile tool. Without that tool, say which content you need.',
    taskOnComputer:
        'The files below belong to this Task. You cannot open them: you have the name, type and size ' +
        'of each, not its content. When you need the content, say so.',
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
 * The files of the message an Agent has to answer, or of the Task it works on, as a block of its
 * own. A name is text from a person and may come from anywhere, so it never stands inside the
 * message or the brief the Agent acts on.
 */
export function attachedFilesBlock(
    files: readonly AttachedFile[] | null | undefined,
    owner: keyof typeof FILES_LEADS = 'message',
): string | null {
    const lines = attachedFileLines(files);
    if (lines.length === 0) return null;
    return fenceUntrusted('attached_files', lines.join('\n'), {
        preamble: `${FILES_LEADS[owner]} ${untrustedPreamble('the names of these files')}`,
    });
}
