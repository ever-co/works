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

/**
 * The API refuses a negative cap, so the field never takes a sign. Without one the
 * field holds only digits and a decimal point, which read left to right in every
 * language; a minus sign shows as "5-" on a right-to-left page.
 */
const SIGN_CHARACTERS = new Set(['-', '+']);

export function isSignKey(key: string): boolean {
    return SIGN_CHARACTERS.has(key);
}

/**
 * Pasted text with a sign anywhere in it. The browser reads a pasted "+5" as 5 but
 * still shows the plus, as "5+" on a right-to-left page, so the paste is refused.
 */
export function hasSign(text: string): boolean {
    return [...text].some((character) => SIGN_CHARACTERS.has(character));
}

/** A pasted or dropped amount that starts with a minus sign. */
export function isNegativeInput(value: string): boolean {
    return value.trim().startsWith('-');
}
