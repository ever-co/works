import deepmerge from 'deepmerge';

/**
 * A translated list takes the place of the English one. deepmerge's default appends it, which left
 * the English items in front of the translated ones.
 */
function translatedItems(english: unknown[], own: unknown[]): unknown[] {
    const untranslated = english.slice(own.length);
    return [...own, ...untranslated];
}

/** A locale's own messages over the English ones, so a missing text falls back to English. */
export function mergeMessages<T extends object>(english: T, own: Partial<T>): T {
    return deepmerge<T>(english, own, { arrayMerge: translatedItems });
}
