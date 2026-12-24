import { optionalTextWithoutNul } from './sanitize.util';

/**
 * The name an attached file is shown under: the one it was sent with, else the one of the stored
 * upload. Equal files are stored once, under the first name, so the two can differ.
 */
export function attachmentName(
    sentName: string | null | undefined,
    uploadName: string | null | undefined,
): string | null {
    const sent = optionalTextWithoutNul(sentName)?.trim();
    if (sent) return sent;
    return uploadName ?? null;
}
