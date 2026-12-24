/** A text without capitals, outer spaces and double spaces. */
export function comparableText(value: string | undefined): string {
    return String(value ?? '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
}

/**
 * A name without what is often written in two ways: "Next.js" and "NextJS", "Acme, Inc." and
 * "Acme Inc", "Café" and "Cafe", "Отчёт" and "Отчет", a wide "ＡＩ" and "AI". `+` and `#` stay,
 * because "C", "C++" and "C#" are different.
 */
export function plainName(name: string | undefined): string {
    return comparableText(name)
        .replace(/\p{So}/gu, '')
        .normalize('NFKD')
        .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
        .normalize('NFKC')
        .replace(/ё/g, 'е')
        .replace(/(?<!\d)\.|\.(?!\d)/g, '')
        .replace(/[^\p{L}\p{M}\p{N}+#.]/gu, '');
}

/** Whether two names are one, whatever their capitals, spaces and signs. */
export function isSameName(one: string, other: string): boolean {
    const name = plainName(one);
    if (name === '') {
        return comparableText(one) === comparableText(other);
    }
    return name === plainName(other);
}
