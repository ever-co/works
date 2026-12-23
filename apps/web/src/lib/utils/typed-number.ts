/** What a written number means. An unclear one has two readings, the larger one first. */
export type WrittenNumber =
    | { kind: 'number'; value: number }
    | { kind: 'unclear'; choices: readonly [number, number] }
    | { kind: 'invalid' };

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
