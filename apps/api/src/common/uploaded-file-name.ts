const STRICT_UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * Line separators and the marks that force a text direction. They are invisible and change
 * how the rest of a name is shown: with U+202E, `photo<U+202E>gnp.exe` reads as `photoexe.png`.
 */
const NAME_DISGUISING_CHARACTERS = /[\u2028-\u202e\u2066-\u2069]/g;

/** `_` for each of them, so what they stood between is never joined (`.<U+202E>.` into `..`). */
export function replaceNameDisguisingCharacters(name: string): string {
    return name.replace(NAME_DISGUISING_CHARACTERS, '_');
}

function decodeUtf8(bytes: Buffer): string | null {
    try {
        return STRICT_UTF8.decode(bytes);
    } catch {
        return null;
    }
}

/**
 * The file name of a multipart upload as the person sees it on their own device.
 *
 * Browsers write the name as UTF-8 bytes without saying so, and the upload library hands every
 * byte over as one character: `план.png` arrives as `Ð¿Ð»Ð°Ð½.png`. A name that is not valid
 * UTF-8 came from a client that writes Latin-1, and a name with a character above U+00FF came
 * from `filename*=UTF-8''…`, which the library decodes itself: both are right as they are.
 *
 * Decoding never adds or removes an ASCII character, so path separators, dots and the file
 * extension are the ones every later check would have seen before.
 */
export function readUploadedFileName(name: string): string {
    const bytes = Buffer.from(name, 'latin1');
    const isOneCharacterPerByte = bytes.toString('latin1') === name;
    const decoded = isOneCharacterPerByte ? decodeUtf8(bytes) : null;
    return replaceNameDisguisingCharacters(decoded ?? name);
}
