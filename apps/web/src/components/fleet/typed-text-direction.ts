/**
 * A path or a command reads from left to right on every page. While the field
 * is empty it keeps the direction of the page, which is the one its translated
 * placeholder is written in.
 */
export function typedTextDirection(value: string): 'ltr' | undefined {
    if (value === '') return undefined;
    return 'ltr';
}
