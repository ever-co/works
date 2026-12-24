/**
 * One part of an address, such as an id or a slug. A slash, `?`, `#` or `%` in it stays a letter of
 * the name. `.` and `..` cannot be written as a name in an address, so they are refused.
 */
export function encodeAddressPart(value: string | number): string {
    const part = String(value);
    if (part === '.' || part === '..') {
        throw new Error(`"${part}" cannot be part of an address`);
    }
    return encodeURIComponent(part);
}

/** The value of a part that a page got from its own address, where it is still encoded. */
export function decodeAddressPart(part: string): string {
    try {
        return decodeURIComponent(part);
    } catch {
        return part;
    }
}
