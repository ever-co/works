import { currencySigns } from './money';
import {
    readWrittenNumber,
    SPACE_AROUND,
    withoutSigns,
    withPlainDigits,
    type PlainNumberReader,
} from './typed-number';

/** An unclear amount has two readings, the larger one first. */
export type TypedMoney =
    | { kind: 'empty' }
    | { kind: 'amount'; cents: number }
    | { kind: 'unclear'; choices: readonly [number, number] }
    | { kind: 'invalid' };

/** Every money field takes the dollar sign, whatever its currency. */
const AROUND_THE_AMOUNT = /^[\s$\u200e\u200f]+|[\s$\u200e\u200f]+$/g;

/**
 * What a person means by the amount they typed. Everything `readPlain` takes keeps its meaning,
 * with one exception: in a language with a decimal comma, `1.234` would be saved as 1.23 without
 * a word, so there the person says which of the two amounts it is.
 */
export function readTypedMoney(
    value: string,
    locale: string,
    readPlain: PlainNumberReader,
    currency = 'usd',
): TypedMoney {
    const isEmpty = value.trim() === '';
    if (isEmpty) return { kind: 'empty' };

    const copied = withPlainDigits(value).replace(SPACE_AROUND, '');
    const signs = currencySigns(currency, locale);
    const typed = withoutSigns(copied, signs).replace(AROUND_THE_AMOUNT, '');
    // `Number('')` is 0, so a lone `$` would be an amount of nothing.
    if (typed === '') return { kind: 'invalid' };

    const written = readWrittenNumber(typed, locale, readPlain);
    if (written.kind !== 'number') return written;
    return { kind: 'amount', cents: written.value };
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

/** The amount without its decimals when it has no cents: `25`, but `12.50`. */
export function shortMoneyText(cents: number, locale: string): string {
    const hasNoCents = cents % 100 === 0;
    if (hasNoCents) return moneyDraftText(cents, locale, 0);
    return moneyDraftText(cents, locale);
}

/**
 * The amount one step up or down from the typed one, the way a number field counts: an empty
 * field starts at zero and nothing goes below the smallest amount. No answer means no step.
 */
export function steppedCents(typed: TypedMoney, step: number, minCents: number): number | null {
    if (typed.kind === 'invalid' || typed.kind === 'unclear') return null;
    let from = 0;
    if (typed.kind === 'amount') from = typed.cents;
    const next = Math.max(minCents, from + step);
    const goesUpInstead = step < 0 && next > from;
    if (goesUpInstead) return null;
    return next;
}
