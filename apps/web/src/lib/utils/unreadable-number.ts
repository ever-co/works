/**
 * What a number field hands over while its text is no number. It is no text itself, so neither a
 * form nor the API can take it for a setting.
 */
export class UnreadableNumber {
    constructor(readonly text: string) {}
}

/** Whether a setting, or anything in a list or group of settings, is still such a text. */
export function holdsUnreadableNumber(value: unknown): boolean {
    if (value instanceof UnreadableNumber) return true;
    if (typeof value !== 'object' || value === null) return false;
    return Object.values(value).some(holdsUnreadableNumber);
}
