/** How long a key lasts, in the language of the page: `30 days`, `1 year`, in German `30 Tage`. */
export function keyLifetime(length: number, unit: 'day' | 'year', locale: string): string {
    return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(
        length,
    );
}
