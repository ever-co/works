/** A number with a fixed number of decimals and the decimal sign of the page: `0.92`, `0,92` in German. */
export function fixedText(value: number, decimals: number, locale: string): string {
    return new Intl.NumberFormat(locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: false,
    }).format(value);
}

/**
 * A large count in short, for the languages other than English: `48,2 k` in French, `4.8万` in Japanese.
 * German has no short form for thousands, so the count stays exact there: `48.234`.
 */
export function compactCount(value: number, locale: string): string {
    return new Intl.NumberFormat(locale, {
        notation: 'compact',
        maximumFractionDigits: 1,
    }).format(value);
}
