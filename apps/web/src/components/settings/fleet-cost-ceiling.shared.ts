import { FLEET_MAX_DAILY_COST_CEILING_CENTS } from '@ever-works/contracts';
import { formatMoneyCents } from '@/lib/utils/money';
import { moneyDraftText } from '@/lib/utils/typed-money';

/**
 * Fleet cost accounting (EW-777) — the dollars ⇄ cents helpers the
 * ceiling editors share. Pure, so they are unit-tested without React.
 */

/**
 * Cents → `"12.50"`, or `"12,50"` where the page writes a comma; null → empty (the input's "no
 * ceiling" state).
 */
export function centsToUsdInput(cents: number | null | undefined, locale = 'en'): string {
    if (cents === null || cents === undefined || !Number.isFinite(cents)) return '';
    return moneyDraftText(cents, locale);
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

/** Cents → `"$12.50"` for display, in the language of the page. */
export function formatCeilingCents(
    cents: number | null | undefined,
    locale: string,
): string | null {
    if (cents === null || cents === undefined || !Number.isFinite(cents)) return null;
    return formatMoneyCents(cents, 'usd', locale);
}
