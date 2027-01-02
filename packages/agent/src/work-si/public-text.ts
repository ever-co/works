export function plainPublicText(text: string) {
    return !/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]|https?:\/\/|[\w.+-]+@[\w.-]+|bearer\s|-----BEGIN /i.test(
        text,
    );
}

/** Validate incoming publication text before clipping. With the Unicode flag a
 * valid surrogate pair is a single code point outside this range. */
export function publicSourceText(text: string) {
    return !/[\ud800-\udfff]/u.test(text) && plainPublicText(text);
}

/** Keep the public UTF-16 limit without ending on half a supplementary character.
 * Validate source text first. A stored KB proof can end on the leading
 * surrogate of a valid pair, so validate its visible prefix after clipping. */
export function publicPrefix(text: string, limit: number) {
    const last = text.charCodeAt(limit - 1);
    return text.slice(0, last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit);
}
