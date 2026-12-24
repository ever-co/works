import { currencySigns } from './money';

/** What a written number means. An unclear one has two readings, the larger one first. */
export type WrittenNumber =
    | { kind: 'number'; value: number }
    | { kind: 'unclear'; choices: readonly [number, number] }
    | { kind: 'invalid' };

export type TypedNumber = { kind: 'empty' } | WrittenNumber;

/** Reads a plain number such as `12.50`. No answer means that the field does not take this number. */
export type PlainNumberReader = (plain: string) => number | null | undefined;

/** `１２` from a Japanese or Chinese keyboard, `١٢` from an Arabic one: a number field takes them too. */
const WIDE_SIGNS = /[\uff01-\uff5e]/g;
const WIDE_TO_PLAIN = 0xfee0;
const ARABIC_DIGITS = /[\u0660-\u0669]/g;
const ARABIC_ZERO = 0x0660;

/** A copied number brings spaces and invisible direction marks. */
export const SPACE_AROUND = /^[\s\u200e\u200f]+|[\s\u200e\u200f]+$/g;

/** `1.234` and `1,234`: a thousand and more for one person, a little over one for another. */
const ONE_SIGN_THREE_DIGITS = /^([1-9]\d{0,2})[.,](\d{3})$/;

/** `12,50`. A comma before one or two digits never separates thousands. */
const COMMA_DECIMALS = /^\d+,\d{1,2}$/;

/** `5,` before the cents are typed. */
const COMMA_AT_THE_END = /^\d+,$/;

/** `0,125`, `1234,567`: in a language with a decimal comma nothing else is left. */
const ONLY_A_COMMA = /^\d*,\d+$/;

/** `1.234,50`, `1,234.50`, `1 234,50`, `1'234.50`, `1,234`. */
const GROUPED_THOUSANDS = /^([1-9]\d{0,2}(?:([.,\s'\u2019])\d{3})(?:\2\d{3})*)(?:([.,])(\d+))?$/;

/** `1,00,000`, the way Hindi groups a large amount. */
const INDIAN_THOUSANDS = /^\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?$/;

export function writesDecimalsWithComma(locale: string): boolean {
    const parts = new Intl.NumberFormat(locale).formatToParts(0.5);
    return parts.some((part) => part.type === 'decimal' && part.value === ',');
}

/** The number the way `Number` reads it. Signs that do not fit together stay as they are. */
function withDecimalPoint(typed: string, locale: string): string {
    if (COMMA_DECIMALS.test(typed)) return typed.replace(',', '.');
    if (COMMA_AT_THE_END.test(typed)) return typed.replace(',', '');
    if (INDIAN_THOUSANDS.test(typed)) return typed.replaceAll(',', '');
    if (ONLY_A_COMMA.test(typed) && writesDecimalsWithComma(locale)) return typed.replace(',', '.');
    const grouped = GROUPED_THOUSANDS.exec(typed);
    if (!grouped) return typed;
    const [, thousands, groupSign, decimalSign, decimals] = grouped;
    if (groupSign === decimalSign) return typed;
    const whole = thousands.replace(/\D/g, '');
    return decimals ? `${whole}.${decimals}` : whole;
}

function plainNumber(typed: string, locale: string, maxDecimals: number): string {
    const plain = withDecimalPoint(typed, locale);
    const [, decimals = ''] = plain.split('.');
    if (decimals.length > maxDecimals) return typed;
    return plain;
}

export function withPlainDigits(value: string): string {
    return value
        .replace(WIDE_SIGNS, (sign) => String.fromCharCode(sign.charCodeAt(0) - WIDE_TO_PLAIN))
        .replace(ARABIC_DIGITS, (digit) => String(digit.charCodeAt(0) - ARABIC_ZERO))
        .replace(/\u066b/g, '.')
        .replace(/\u066c/g, ',');
}

/** Takes off one sign on each side, in small or capital letters: `$12.50 usd`. */
export function withoutSigns(typed: string, signs: readonly string[]): string {
    const capitals = signs.map((sign) => sign.toUpperCase());
    const inFront = capitals.find((sign) => typed.toUpperCase().startsWith(sign)) ?? '';
    const rest = typed.slice(inFront.length);
    const behind = capitals.find((sign) => rest.toUpperCase().endsWith(sign)) ?? '';
    return rest.slice(0, rest.length - behind.length);
}

/** `1` or `-`, for a metric without a unit. Taken off, it would leave another number. */
const UNIT_LIKE_A_NUMBER = /^[\d\s.,'\u2019+\-\u2212]*$/;

/** `usd` can be written `$` too, any other unit only the way it is. */
function signsOfUnit(unit: string, locale: string): string[] {
    const name = unit.trim();
    if (UNIT_LIKE_A_NUMBER.test(name)) return [];
    return currencySigns(name, locale);
}

function isNumber(value: number | null | undefined): value is number {
    return typeof value === 'number';
}

/**
 * What a person means by the number they typed. Everything `readPlain` takes keeps its meaning,
 * with one exception: in a language with a decimal comma, `1.234` can be a thousand and more, so
 * both readings come back. With thousands or a comma it takes no more than `maxDecimals`, two as in
 * an amount of money.
 */
export function readWrittenNumber(
    typed: string,
    locale: string,
    readPlain: PlainNumberReader,
    maxDecimals = 2,
): WrittenNumber {
    const oneSign = ONE_SIGN_THREE_DIGITS.exec(typed);
    if (oneSign && writesDecimalsWithComma(locale)) {
        const [, left, right] = oneSign;
        const asThousands = readPlain(`${left}${right}`);
        const asDecimals = readPlain(`${left}.${right}`);
        if (!isNumber(asThousands) || !isNumber(asDecimals)) return { kind: 'invalid' };
        return { kind: 'unclear', choices: [asThousands, asDecimals] };
    }

    const value = readPlain(typed) ?? readPlain(plainNumber(typed, locale, maxDecimals));
    if (!isNumber(value)) return { kind: 'invalid' };
    return { kind: 'number', value };
}

/** A number the way `Number` writes it, without its other forms such as `0x10` or `Infinity`. */
const PLAIN_NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

/** A copied number brings its unit: `25 %`, `1.000 €`. */
const UNIT_AROUND = /^[\s\p{Sc}%\u066a\u200e\u200f\u061c]+|[\s\p{Sc}%\u066a\u200e\u200f\u061c]+$/gu;

const SIGN_IN_FRONT = /^[-+\u2212]/;
const MINUS_IN_FRONT = /^[-\u2212]/;
const DIRECTION_MARKS = /[\u200e\u200f\u061c]/g;

function readPlainNumber(plain: string): number | null {
    if (!PLAIN_NUMBER.test(plain)) return null;
    const value = Number(plain);
    if (!Number.isFinite(value)) return null;
    return value;
}

function withSign(written: WrittenNumber, isNegative: boolean): WrittenNumber {
    if (!isNegative) return written;
    if (written.kind === 'number') return { kind: 'number', value: -written.value };
    if (written.kind === 'invalid') return written;
    const [asThousands, asDecimals] = written.choices;
    return { kind: 'unclear', choices: [-asThousands, -asDecimals] };
}

function readSignedNumber(
    value: string,
    locale: string,
    unit: string,
    readSize: (size: string) => WrittenNumber,
): TypedNumber {
    const isEmpty = value.trim() === '';
    if (isEmpty) return { kind: 'empty' };

    const copied = withPlainDigits(value).replace(SPACE_AROUND, '');
    const typed = withoutSigns(copied, signsOfUnit(unit, locale)).replace(UNIT_AROUND, '');
    const isNegative = MINUS_IN_FRONT.test(typed);
    const size = typed.replace(SIGN_IN_FRONT, '').replace(UNIT_AROUND, '');
    return withSign(readSize(size), isNegative);
}

/**
 * Reads a number that is not an amount of money: it can be negative and have any decimals. The unit
 * may stand next to it, as in `1000 users`.
 */
export function readTypedNumber(value: string, locale: string, unit = ''): TypedNumber {
    return readSignedNumber(value, locale, unit, (size) =>
        readWrittenNumber(size, locale, readPlainNumber, Infinity),
    );
}

/** Reads a number without decimals: `1.000` is a thousand in every language, `1,5` is no number. */
export function readWholeNumber(value: string, locale: string, unit = ''): TypedNumber {
    return readSignedNumber(value, locale, unit, (size) => {
        const withoutGrouping = size.replace(ONE_SIGN_THREE_DIGITS, '$1$2');
        const written = readWrittenNumber(withoutGrouping, locale, readPlainNumber, Infinity);
        const isWhole = written.kind === 'number' && Number.isInteger(written.value);
        if (!isWhole) return { kind: 'invalid' };
        return written;
    });
}

/**
 * An unclear number is the thousand when the field cannot take the small reading. When it cannot
 * take the thousand either, its limits refuse it. A small number is never assumed: `1.000` is the
 * usual way to write a thousand on such a page.
 */
export function withPossibleReading(
    typed: TypedNumber,
    isPossible: (value: number) => boolean,
): TypedNumber {
    if (typed.kind !== 'unclear') return typed;
    const [asThousands, asDecimals] = typed.choices;
    if (isPossible(asDecimals)) return typed;
    return { kind: 'number', value: asThousands };
}

/** A number with the decimal sign of the page and without grouping: `1234`, `1,234`. */
export function numberText(value: number, locale: string, minimumDecimals = 0): string {
    return new Intl.NumberFormat(locale, {
        minimumFractionDigits: minimumDecimals,
        maximumFractionDigits: 20,
        useGrouping: false,
        numberingSystem: 'latn',
    })
        .format(value)
        .replace(DIRECTION_MARKS, '');
}

/** The number a field shows. `1,234` gets one more zero, so the field never asks about its own text. */
export function numberDraftText(value: number, locale: string): string {
    const text = numberText(value, locale);
    const isUnclear = readTypedNumber(text, locale).kind === 'unclear';
    if (!isUnclear) return text;
    return numberText(value, locale, 4);
}

/**
 * One step up or down from the typed number, the way a number field counts: an empty field starts at
 * zero. No answer means no step.
 */
export function steppedNumber(typed: TypedNumber, step: number, min = -Infinity): number | null {
    if (typed.kind === 'invalid' || typed.kind === 'unclear') return null;
    let from = 0;
    if (typed.kind === 'number') from = typed.value;
    // Without the rounding 1.005 - 1 is 0.004999999999999893.
    const next = Number((from + step).toFixed(12));
    return Math.max(min, next);
}
