/** An unclear amount has two readings, the larger one first. */
export type TypedMoney =
    | { kind: 'empty' }
    | { kind: 'amount'; cents: number }
    | { kind: 'unclear'; choices: readonly [number, number] }
    | { kind: 'invalid' };

/** Reads a plain number such as `12.50`. No answer means that the field does not take this amount. */
export type PlainAmountReader = (plain: string) => number | null | undefined;

/** A copied amount brings its dollar sign, spaces and invisible direction marks. */
const AROUND_THE_AMOUNT = /^[\s$\u200e\u200f]+|[\s$\u200e\u200f]+$/g;

/** `1.234` and `1,234`: a thousand and more for one person, a little over one for another. */
const ONE_SIGN_THREE_DIGITS = /^([1-9]\d{0,2})[.,](\d{3})$/;

/** `12,50`. A comma before one or two digits never separates thousands. */
const COMMA_DECIMALS = /^\d+,\d{1,2}$/;

/** `1.234,50`, `1,234.50`, `1 234,50`, `1,234`. */
const GROUPED_THOUSANDS = /^([1-9]\d{0,2}(?:([.,\s])\d{3})(?:\2\d{3})*)(?:([.,])(\d{1,2}))?$/;

export function writesDecimalsWithComma(locale: string): boolean {
    const parts = new Intl.NumberFormat(locale).formatToParts(0.5);
    return parts.some((part) => part.type === 'decimal' && part.value === ',');
}

/** The amount the way `Number` reads it. Signs that do not fit together stay as they are. */
function plainAmount(typed: string): string {
    if (COMMA_DECIMALS.test(typed)) return typed.replace(',', '.');
    const grouped = GROUPED_THOUSANDS.exec(typed);
    if (!grouped) return typed;
    const [, thousands, groupSign, decimalSign, decimals] = grouped;
    if (groupSign === decimalSign) return typed;
    const whole = thousands.replace(/\D/g, '');
    return decimals ? `${whole}.${decimals}` : whole;
}

function isAmount(cents: number | null | undefined): cents is number {
    return typeof cents === 'number';
}

/**
 * What a person means by the amount they typed. Everything `readPlain` takes keeps its meaning,
 * with one exception: in a language with a decimal comma, `1.234` would be saved as 1.23 without
 * a word, so there the person says which of the two amounts it is.
 */
export function readTypedMoney(
    value: string,
    locale: string,
    readPlain: PlainAmountReader,
): TypedMoney {
    const isEmpty = value.trim() === '';
    if (isEmpty) return { kind: 'empty' };

    const typed = value.replace(AROUND_THE_AMOUNT, '');
    const oneSign = ONE_SIGN_THREE_DIGITS.exec(typed);
    if (oneSign && writesDecimalsWithComma(locale)) {
        const [, left, right] = oneSign;
        const asThousands = readPlain(`${left}${right}`);
        const asDecimals = readPlain(`${left}.${right}`);
        if (!isAmount(asThousands) || !isAmount(asDecimals)) return { kind: 'invalid' };
        return { kind: 'unclear', choices: [asThousands, asDecimals] };
    }

    const cents = readPlain(typed) ?? readPlain(plainAmount(typed));
    if (!isAmount(cents)) return { kind: 'invalid' };
    return { kind: 'amount', cents };
}
