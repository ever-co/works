import { wallClock } from './tasks/recurrence-ends-at.shared';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Date and time fields (`<input type="datetime-local">`, `<input type="date">`) hold a clock time
 * without a zone. These read and fill them in the zone the page shows its times in, so the field
 * and the text beside it agree. Without a zone they use the browser's own, as `Date` does.
 */

function wallClockText(iso: string | null | undefined, timeZone: string | undefined): string {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return new Date(wallClock(date, timeZone)).toISOString();
}

/** An instant as the `YYYY-MM-DDTHH:mm` a `datetime-local` field wants; empty when there is none. */
export function dateTimeInputOf(iso: string | null | undefined, timeZone?: string): string {
    return wallClockText(iso, timeZone).slice(0, 16);
}

/** An instant as the `YYYY-MM-DD` a `date` field wants; empty when there is none. */
export function dateInputOf(iso: string | null | undefined, timeZone?: string): string {
    return wallClockText(iso, timeZone).slice(0, 10);
}

/**
 * The instant of a typed `YYYY-MM-DDTHH:mm[:ss]`, `null` when it is no date. A clock time that a
 * change to or from summer time repeats or skips is read with the offset before the change, the
 * rule `Date` follows.
 */
export function instantOfInput(value: string, timeZone?: string): Date | null {
    const typed = Date.parse(`${value}Z`);
    if (Number.isNaN(typed)) return null;

    const instantWithOffsetAt = (moment: number) =>
        new Date(typed - (wallClock(new Date(moment), timeZone) - moment));
    const earlier = instantWithOffsetAt(typed - ONE_DAY_MS);
    if (wallClock(earlier, timeZone) === typed) return earlier;
    const later = instantWithOffsetAt(typed + ONE_DAY_MS);
    if (wallClock(later, timeZone) === typed) return later;
    return earlier;
}
