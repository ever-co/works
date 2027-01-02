/** The full days a person has to read the new version. The day they first saw the notice comes on top. */
export const TERMS_NOTICE_DAYS = 30;

export const TERMS_NOTICE_ENV = {
    version: 'TERMS_UPDATE_NOTICE_VERSION',
    date: 'TERMS_UPDATE_NOTICE_DATE',
    url: 'TERMS_UPDATE_NOTICE_URL',
} as const;

/** What the operator of this installation announces. */
export interface TermsNoticeSettings {
    /** The version of the Terms of Service that is announced, as the legal corpus numbers it. */
    version: string;
    /** The day that version was published (`YYYY-MM-DD`, UTC). Nothing is shown before it. */
    publishedOn: string;
    /** The page that says what changes. */
    changesUrl: string;
}

export type TermsNoticeSettingsResult =
    { settings: TermsNoticeSettings; problem: null } | { settings: null; problem: string | null };

const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;

function isCalendarDay(value: string): boolean {
    if (!CALENDAR_DAY.test(value)) return false;
    const day = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

function isWebAddress(value: string): boolean {
    if (!URL.canParse(value)) return false;
    return ['https:', 'http:'].includes(new URL(value).protocol);
}

/**
 * Read the three settings. They belong together: with none of them nothing is
 * announced, which is how every installation starts, and with one missing or
 * unreadable nothing is announced either and `problem` names it.
 */
export function readTermsNoticeSettings(env: NodeJS.ProcessEnv): TermsNoticeSettingsResult {
    const version = env[TERMS_NOTICE_ENV.version]?.trim() ?? '';
    const publishedOn = env[TERMS_NOTICE_ENV.date]?.trim() ?? '';
    const changesUrl = env[TERMS_NOTICE_ENV.url]?.trim() ?? '';

    const isUnset = [version, publishedOn, changesUrl].every((value) => value === '');
    if (isUnset) return { settings: null, problem: null };

    if (version === '') {
        return { settings: null, problem: `${TERMS_NOTICE_ENV.version} is missing` };
    }
    if (!isCalendarDay(publishedOn)) {
        return {
            settings: null,
            problem: `${TERMS_NOTICE_ENV.date} must be a day written as YYYY-MM-DD`,
        };
    }
    if (!isWebAddress(changesUrl)) {
        return {
            settings: null,
            problem: `${TERMS_NOTICE_ENV.url} must be a full web address`,
        };
    }
    return { settings: { version, publishedOn, changesUrl }, problem: null };
}

/**
 * The calendar day (`YYYY-MM-DD`) from which, at 00:00 UTC, the new version applies to somebody who
 * first saw the notice then.
 */
export function termsApplyFrom(firstSeenAt: Date): string {
    const day = new Date(firstSeenAt);
    day.setUTCDate(day.getUTCDate() + TERMS_NOTICE_DAYS + 1);
    return day.toISOString().slice(0, 10);
}
