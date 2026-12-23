import { fixedText } from './number-text';

/** The units a size is written in. The powers of 1000 and of 1024 share KB, MB and GB, as the texts do. */
export type SizeUnit = 'B' | 'KB' | 'MB' | 'GB' | 'TB' | 'PB' | 'KiB' | 'MiB' | 'GiB';

type UnitNames = Readonly<Record<SizeUnit, string>>;

const FRENCH_UNITS: UnitNames = {
    B: 'o',
    KB: 'Ko',
    MB: 'Mo',
    GB: 'Go',
    TB: 'To',
    PB: 'Po',
    KiB: 'Kio',
    MiB: 'Mio',
    GiB: 'Gio',
};

const RUSSIAN_UNITS: UnitNames = {
    B: 'Б',
    KB: 'КБ',
    MB: 'МБ',
    GB: 'ГБ',
    TB: 'ТБ',
    PB: 'ПБ',
    KiB: 'КиБ',
    MiB: 'МиБ',
    GiB: 'ГиБ',
};

const UKRAINIAN_UNITS: UnitNames = {
    ...RUSSIAN_UNITS,
    KiB: 'КіБ',
    MiB: 'МіБ',
    GiB: 'ГіБ',
};

/** The languages whose texts do not say "KB" and "MB". `Intl` has units too, but writes "kB". */
const UNIT_NAMES: Readonly<Record<string, UnitNames>> = {
    fr: FRENCH_UNITS,
    ru: RUSSIAN_UNITS,
    uk: UKRAINIAN_UNITS,
};

function amountText(value: number, locale: string, decimals?: number): string {
    if (decimals === undefined) {
        return new Intl.NumberFormat(locale, { useGrouping: false }).format(value);
    }
    return fixedText(value, decimals, locale);
}

/**
 * A size the way the language of the page writes it: "1.2 GB", "1,2 GB" in German, "1,2 Go" in
 * French. With `decimals` it always has that many ("2.0 MB"), without it only the ones it needs.
 */
export function sizeText(value: number, unit: SizeUnit, locale: string, decimals?: number): string {
    const number = amountText(value, locale, decimals);
    return `${number} ${UNIT_NAMES[locale]?.[unit] ?? unit}`;
}
