/** Control characters except the tab and the line break. */
const CONTROL_CHARACTERS = /(?![\t\n])\p{Cc}/gu;

/**
 * Text that somebody else wrote (a title, a message, a file) as it may reach the terminal:
 * without the control characters that move the cursor, clear the screen or recolor other lines.
 */
export function plainText(text: string): string {
    return text.replace(/\r\n/g, '\n').replace(CONTROL_CHARACTERS, '');
}

/** The same text on one line and at most `limit` characters long, for a table or a list. */
export function oneLine(text: string, limit = 100): string {
    const line = plainText(text).replace(/\s+/g, ' ').trim();
    if (line.length <= limit) {
        return line;
    }
    return `${line.slice(0, limit - 1).trimEnd()}…`;
}
