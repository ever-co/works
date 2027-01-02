/** A name that no address can carry, so there is nothing to find under it. */
export class UnusableAddressPartError extends Error {}

/**
 * One part of an address, such as an id or a slug. A slash, `?`, `#` or `%` in it stays a letter of
 * the name. `.` and `..` cannot be written as a name in an address, so they are refused.
 */
export function encodeAddressPart(value: string | number): string {
    const part = String(value);
    if (part === '.' || part === '..') {
        throw new UnusableAddressPartError(`"${part}" cannot be part of an address`);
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

/** A path such as `brand/voice.md` for a link. Its slashes stay, a name keeps every other letter. */
export function encodeAddressPath(path: string): string {
    return path
        .split('/')
        .map((part) => encodeURIComponent(part))
        .join('/');
}

const PARTS_WITHOUT_A_NAME = new Set(['', '.', '..']);

/**
 * The path that a catch-all page got from its own address, such as `brand/voice.md`. Parts without
 * a name are left out. A slash hidden in a part names nothing a page can show, so the path is empty.
 */
export function decodeAddressPath(parts: string[]): string {
    const names = parts.map((part) => decodeAddressPart(part));
    const hidesSlash = names.some((name) => /[/\\]/.test(name));
    if (hidesSlash) return '';
    return names.filter((name) => !PARTS_WITHOUT_A_NAME.has(name)).join('/');
}
