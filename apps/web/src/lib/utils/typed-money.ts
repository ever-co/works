/** An unclear amount has two readings, the larger one first. */
export type TypedMoney =
    | { kind: 'empty' }
    | { kind: 'amount'; cents: number }
    | { kind: 'unclear'; choices: readonly [number, number] }
    | { kind: 'invalid' };

/** Reads a plain number such as `12.50`. No answer means that the field does not take this amount. */
export type PlainAmountReader = (plain: string) => number | null | undefined;

/** `１２` from a Japanese or Chinese keyboard, `١٢` from an Arabic one: a number field takes them too. */
const WIDE_SIGNS = /[\uff01-\uff5e]/g;
const WIDE_TO_PLAIN = 0xfee0;
const ARABIC_DIGITS = /[\u0660-\u0669]/g;
const ARABIC_ZERO = 0x0660;

/** A copied amount brings spaces and invisible direction marks. */
const SPACE_AROUND = /^[\s\u200e\u200f]+|[\s\u200e\u200f]+$/g;

/** Every money field takes the dollar sign, whatever its currency. */
const AROUND_THE_AMOUNT = /^[\s$\u200e\u200f]+|[\s$\u200e\u200f]+$/g;

/** `1.234` and `1,234`: a thousand and more for one person, a little over one for another. */
const ONE_SIGN_THREE_DIGITS = /^([1-9]\d{0,2})[.,](\d{3})$/;

/** `12,50`. A comma before one or two digits never separates thousands. */
const COMMA_DECIMALS = /^\d+,\d{1,2}$/;

/** `5,` before the cents are typed. */
const COMMA_AT_THE_END = /^\d+,$/;

/** `1.234,50`, `1,234.50`, `1 234,50`, `1'234.50`, `1,234`. */
const GROUPED_THOUSANDS =
    /^([1-9]\d{0,2}(?:([.,\s'\u2019])\d{3})(?:\2\d{3})*)(?:([.,])(\d{1,2}))?$/;

/** `1,00,000`, the way Hindi groups a large amount. */
const INDIAN_THOUSANDS = /^\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d{1,2})?$/;

export function writesDecimalsWithComma(locale: string): boolean {
    const parts = new Intl.NumberFormat(locale).formatToParts(0.5);
    return parts.some((part) => part.type === 'decimal' && part.value === ',');
}

/** The amount the way `Number` reads it. Signs that do not fit together stay as they are. */
function plainAmount(typed: string): string {
    if (COMMA_DECIMALS.test(typed)) return typed.replace(',', '.');
    if (COMMA_AT_THE_END.test(typed)) return typed.replace(',', '');
    if (INDIAN_THOUSANDS.test(typed)) return typed.replaceAll(',', '');
    const grouped = GROUPED_THOUSANDS.exec(typed);
    if (!grouped) return typed;
    const [, thousands, groupSign, decimalSign, decimals] = grouped;
    if (groupSign === decimalSign) return typed;
    const whole = thousands.replace(/\D/g, '');
    return decimals ? `${whole}.${decimals}` : whole;
}

function withPlainDigits(value: string): string {
    return value
        .replace(WIDE_SIGNS, (sign) => String.fromCharCode(sign.charCodeAt(0) - WIDE_TO_PLAIN))
        .replace(ARABIC_DIGITS, (digit) => String(digit.charCodeAt(0) - ARABIC_ZERO))
        .replace(/\u066b/g, '.')
        .replace(/\u066c/g, ',');
}

/** What the page writes next to an amount in this currency, the longest first: `EUR`, `€`. */
function currencySigns(currency: string, locale: string): string[] {
    const code = currency.toUpperCase();
    try {
        const signs = (['symbol', 'narrowSymbol'] as const).map((currencyDisplay) => {
            const format = new Intl.NumberFormat(locale, {
                style: 'currency',
                currency: code,
                currencyDisplay,
            });
            const sign = format.formatToParts(0).find((part) => part.type === 'currency');
            return sign?.value ?? code;
        });
        return [code, ...signs].sort((a, b) => b.length - a.length);
    } catch {
        return [code];
    }
}

function withoutCurrencySign(typed: string, currency: string, locale: string): string {
    const signs = currencySigns(currency, locale);
    const inFront = signs.find((sign) => typed.startsWith(sign));
    if (inFront) return typed.slice(inFront.length);
    const behind = signs.find((sign) => typed.endsWith(sign));
    if (behind) return typed.slice(0, -behind.length);
    return typed;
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
    currency = 'usd',
): TypedMoney {
    const isEmpty = value.trim() === '';
    if (isEmpty) return { kind: 'empty' };

    const copied = withPlainDigits(value).replace(SPACE_AROUND, '');
    const typed = withoutCurrencySign(copied, currency, locale).replace(AROUND_THE_AMOUNT, '');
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

/** The amount a field shows for stored cents, with the decimal sign of the page: `12.50`, `12,50`. */
export function moneyDraftText(cents: number, locale: string, minimumDecimals = 2): string {
    return new Intl.NumberFormat(locale, {
        minimumFractionDigits: minimumDecimals,
        maximumFractionDigits: 2,
        useGrouping: false,
        numberingSystem: 'latn',
    }).format(cents / 100);
}

/**
 * The amount one step up or down from the typed one, the way a number field counts: an empty
 * field starts at zero and nothing goes below the smallest amount. No answer means no step.
 */
export function steppedCents(typed: TypedMoney, step: 1 | -1, minCents: number): number | null {
    if (typed.kind === 'invalid' || typed.kind === 'unclear') return null;
    let from = 0;
    if (typed.kind === 'amount') from = typed.cents;
    const next = Math.max(minCents, from + step);
    const goesUpInstead = step < 0 && next > from;
    if (goesUpInstead) return null;
    return next;
}
