/** Files whose viewer shows all of their text. */
const TYPES_SHOWN_WHOLE: ReadonlySet<string> = new Set([
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'text/tab-separated-values',
]);

/**
 * Whether the text of an uploaded file has to stand under its viewer: a player
 * has none, and a format without a viewer only offers the download.
 */
export function showsTextUnderViewer(bareType: string, body: string): boolean {
    return !TYPES_SHOWN_WHOLE.has(bareType) && body.trim().length > 0;
}
