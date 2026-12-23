import { FLEET_MAX_DAILY_COST_CEILING_CENTS } from '@ever-works/contracts';
import { formatMoneyCents } from '@/lib/utils/money';

/**
 * Fleet cost accounting (EW-777) — the dollars ⇄ cents helpers the
 * ceiling editors share. Pure, so they are unit-tested without React.
 */

/** Cents → `"12.50"`; null → empty (the input's "no ceiling" state). */
export function centsToUsdInput(cents: number | null | undefined): string {
    if (cents === null || cents === undefined || !Number.isFinite(cents)) return '';
    return (cents / 100).toFixed(2);
}

/**
 * `"12.50"` → 1250 cents. Returns null for an EMPTY field (clear the
 * ceiling) and `undefined` for a value the API would refuse (not a
 * number, zero, negative, or above the contract cap), so the form can
 * say so instead of sending it.
 */
export function usdInputToCents(value: string): number | null | undefined {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const usd = Number(trimmed.replace(/^\$/, ''));
    if (!Number.isFinite(usd) || usd <= 0) return undefined;
    const cents = Math.round(usd * 100);
    if (cents < 1 || cents > FLEET_MAX_DAILY_COST_CEILING_CENTS) return undefined;
    return cents;
}

/** `null` cents clear the ceiling. An unclear amount has two readings, the larger one first. */
export type TypedCeiling =
    | { kind: 'amount'; cents: number | null }
    | { kind: 'unclear'; choices: readonly [number, number] }
    | { kind: 'invalid' };

/** A copied amount brings its dollar sign, spaces and invisible direction marks. */
const AROUND_THE_AMOUNT = /^[\s$\u200e\u200f]+|[\s$\u200e\u200f]+$/g;

/** `1.234` and `1,234`: a thousand and more for one person, a little over one for another. */
const ONE_SIGN_THREE_DIGITS = /^([1-9]\d{0,2})[.,](\d{3})$/;

/** `12,50`. A comma before one or two digits never separates thousands. */
const COMMA_DECIMALS = /^\d+,\d{1,2}$/;

/** `1.234,50`, `1,234.50`, `1 234,50`, `1,234`. */
const GROUPED_THOUSANDS = /^([1-9]\d{0,2}(?:([.,\s])\d{3})(?:\2\d{3})*)(?:([.,])(\d{1,2}))?$/;

function writesDecimalsWithComma(locale: string): boolean {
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

/**
 * What a person means by the amount they typed. Everything {@link usdInputToCents} takes keeps its
 * meaning, with one exception: in a language with a decimal comma, `1.234` was saved as $1.23
 * without a word, so there the person says which of the two amounts it is.
 */
export function readTypedCeiling(value: string, locale: string): TypedCeiling {
    const isEmpty = value.trim() === '';
    if (isEmpty) return { kind: 'amount', cents: null };

    const typed = value.replace(AROUND_THE_AMOUNT, '');
    const oneSign = ONE_SIGN_THREE_DIGITS.exec(typed);
    if (oneSign && writesDecimalsWithComma(locale)) {
        const [, left, right] = oneSign;
        const asThousands = usdInputToCents(`${left}${right}`);
        const asDecimals = usdInputToCents(`${left}.${right}`);
        if (!asThousands || !asDecimals) return { kind: 'invalid' };
        return { kind: 'unclear', choices: [asThousands, asDecimals] };
    }

    const cents = usdInputToCents(typed) ?? usdInputToCents(plainAmount(typed));
    if (!cents) return { kind: 'invalid' };
    return { kind: 'amount', cents };
}

/** Cents → `"$12.50"` for display, in the language of the page. */
export function formatCeilingCents(
    cents: number | null | undefined,
    locale: string,
): string | null {
    if (cents === null || cents === undefined || !Number.isFinite(cents)) return null;
    return formatMoneyCents(cents, 'usd', locale);
}
