/**
 * A number with a fixed number of decimals and the decimal sign of the page: `0.92`, `0,92` in German.
 * `toFixed` rounds first: `Intl` alone turns 8.35 into 8.4 where these pages have always said 8.3.
 */
export function fixedText(value: number, decimals: number, locale: string): string {
    return new Intl.NumberFormat(locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: false,
    }).format(Number(value.toFixed(decimals)));
}

/**
 * A percentage with the decimal sign and the percent sign of the page: `97.0%`, `97,0 %` in German,
 * `%97,0` in Turkish. Without `decimals` it has at most one, and a whole number has none.
 */
export function percentText(value: number, locale: string, decimals?: number): string {
    const rounded = Number(value.toFixed(decimals ?? 1));
    return new Intl.NumberFormat(locale, {
        style: 'percent',
        minimumFractionDigits: decimals ?? 0,
        maximumFractionDigits: decimals ?? 1,
        useGrouping: false,
    }).format(rounded / 100);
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
