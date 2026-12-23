type FleetDurationUnit = 'second' | 'minute' | 'hour' | 'day';

type FleetDurationDigits = Pick<
    Intl.NumberFormatOptions,
    'minimumIntegerDigits' | 'minimumFractionDigits' | 'maximumFractionDigits'
>;

/** The English pages of Fleet write the international symbols after a space: `5 min`, `3 d`. */
const ENGLISH_SYMBOLS: Record<FleetDurationUnit, string> = {
    second: 's',
    minute: 'min',
    hour: 'h',
    day: 'd',
};

/** One part of a duration in the language of the page: `5 min`, in Turkish `5 dk.`. */
export function fleetDuration(
    value: number,
    unit: FleetDurationUnit,
    locale: string,
    digits: FleetDurationDigits = {},
): string {
    if (locale === 'en') {
        const amount = new Intl.NumberFormat(locale, digits).format(value);
        return `${amount} ${ENGLISH_SYMBOLS[unit]}`;
    }
    // Arabic writes two days as one word, in a form that is wrong after "since".
    const unitDisplay = locale === 'ar' ? 'narrow' : 'short';
    return new Intl.NumberFormat(locale, {
        style: 'unit',
        unit,
        unitDisplay,
        ...digits,
    }).format(value);
}
