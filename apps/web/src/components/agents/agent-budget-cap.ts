/**
 * Dollars ⇄ cents for the Agent spending cap input. Pure, so they are
 * unit-tested without React.
 */

/** Cents → `"50.00"`; no cap → an empty field. */
export function capCentsToInput(cents: number | null): string {
    if (cents === null || !Number.isFinite(cents)) {
        return '';
    }
    return (cents / 100).toFixed(2);
}

/**
 * `"50.00"` → 5000 cents. `null` for a value the form must not send: empty,
 * not a number, or negative. Zero is a real cap that stops every run that
 * would spend; the upper bound is the API's to refuse.
 */
export function capInputToCents(value: string): number | null {
    const trimmed = value.trim();
    if (!trimmed) {
        return null;
    }
    const amount = Number(trimmed);
    const isValidAmount = Number.isFinite(amount) && amount >= 0;
    if (!isValidAmount) {
        return null;
    }
    return Math.round(amount * 100);
}
