/** A number with a fixed number of decimals and the decimal sign of the page: `0.92`, `0,92` in German. */
export function fixedText(value: number, decimals: number, locale: string): string {
    return new Intl.NumberFormat(locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: false,
    }).format(value);
}

/** A large count in short, for the languages other than English: `48.200` in German, `4.82万` in Japanese. */
export function compactCount(value: number, locale: string): string {
    return new Intl.NumberFormat(locale, {
        notation: 'compact',
        maximumSignificantDigits: 3,
    }).format(value);
}
