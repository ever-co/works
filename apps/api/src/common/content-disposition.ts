import { replaceNameDisguisingCharacters } from './uploaded-file-name';

/** The longest name a file system takes. */
const MAX_NAME_LENGTH = 255;

function percentEncode(name: string): string {
    // Half of an emoji has no UTF-8 form, and `encodeURIComponent` throws on it.
    const encodable = name.replace(/\p{Cs}/gu, '_');
    const shortened = Array.from(encodable).slice(0, MAX_NAME_LENGTH).join('');
    return encodeURIComponent(shortened).replace(
        /['()*]/g,
        (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
    );
}

/**
 * The `Content-Disposition` header for a file name a person chose.
 *
 * A header value takes no character above U+00FF (Node throws, the download fails), so a name
 * beyond ASCII is sent twice: with `_` in `filename` for old clients, and in full in `filename*`.
 * Quotes, backslashes and line breaks become `_`, so a name cannot end the value, or swallow its
 * closing quote, and add its own parameters.
 */
export function contentDisposition(type: 'inline' | 'attachment', fileName: string): string {
    const name = replaceNameDisguisingCharacters(fileName).replace(/["\\\r\n]/g, '_');
    const asciiName = name.replace(/[^\x20-\x7e]+/g, '_');
    const header = `${type}; filename="${asciiName}"`;
    if (asciiName === name) return header;
    return `${header}; filename*=UTF-8''${percentEncode(name)}`;
}
