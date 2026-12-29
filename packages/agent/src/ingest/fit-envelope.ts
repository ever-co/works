import { createHash } from 'crypto';
import type { IngestedEventEnvelope } from '@ever-works/contracts';
import { withoutNulCharacters } from '../utils/sanitize.util';

/** Widths of the `ingested_events` columns that hold text of another service. */
export const EVENT_TITLE_WIDTH = 500;
export const EVENT_ACTOR_NAME_WIDTH = 200;
export const EVENT_ID_WIDTH = 200;
export const EVENT_SUBJECT_ID_WIDTH = 200;
export const EVENT_SOURCE_URL_WIDTH = 2048;

/** The part of a long id that stays readable; `#` and a sha256 in hex follow it. */
const READABLE_ID_CHARS = 130;

const ELLIPSIS = '…';

/** What PostgreSQL and MySQL answer when a value does not fit its column. */
const REFUSED_VALUE_CODES: readonly string[] = [
    '22001',
    '22021',
    'ER_DATA_TOO_LONG',
    'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD',
];

/** The texts of an envelope as `ingested_events` can store them. */
export interface FittedEnvelope {
    sourceEventId: string;
    actorName: string | null;
    subjectExternalId: string | null;
    title: string | null;
    sourceUrl: string | null;
}

/**
 * The columns count characters and `length` counts UTF-16 units, so an emoji is two of the latter.
 * Splitting costs time only for a text that may be too long.
 */
function isLongerThan(text: string, width: number): boolean {
    if (text.length <= width) return false;
    return Array.from(text).length > width;
}

function fitText(text: string | null | undefined, width: number): string | null {
    if (text === null || text === undefined) return null;
    const clean = withoutNulCharacters(text);
    if (!isLongerThan(clean, width)) return clean;
    const kept = Array.from(clean).slice(0, width - ELLIPSIS.length);
    return `${kept.join('')}${ELLIPSIS}`;
}

/** Long ids of one calendar begin alike, so the hash of the whole id keeps them apart. */
function fitId(id: string, width: number): string {
    const clean = withoutNulCharacters(id);
    const fitsAsItIs = clean === id && !isLongerThan(id, width);
    if (fitsAsItIs) return id;
    const readable = Array.from(clean).slice(0, READABLE_ID_CHARS).join('');
    const hash = createHash('sha256').update(id).digest('hex');
    return `${readable}#${hash}`;
}

function fitOptionalId(id: string | null | undefined, width: number): string | null {
    if (id === null || id === undefined) return null;
    return fitId(id, width);
}

function fitSourceUrl(sourceUrl: string | null | undefined): string | null {
    if (sourceUrl === null || sourceUrl === undefined) return null;
    const clean = withoutNulCharacters(sourceUrl);
    // Half an address leads nowhere.
    if (isLongerThan(clean, EVENT_SOURCE_URL_WIDTH)) return null;
    return clean;
}

/**
 * The texts of an envelope, shortened to what the columns hold. PostgreSQL and MySQL refuse a longer
 * value, and a refused entry would end the read of its source at the same place every time.
 */
export function fitEnvelope(envelope: IngestedEventEnvelope): FittedEnvelope {
    return {
        sourceEventId: fitId(envelope.sourceEventId, EVENT_ID_WIDTH),
        actorName: fitText(envelope.actor?.name, EVENT_ACTOR_NAME_WIDTH),
        subjectExternalId: fitOptionalId(envelope.subject?.externalId, EVENT_SUBJECT_ID_WIDTH),
        title: fitText(envelope.subject?.title, EVENT_TITLE_WIDTH),
        sourceUrl: fitSourceUrl(envelope.sourceUrl),
    };
}

/** Did the database refuse the values of this one row? Then the next row can still be stored. */
export function isRefusedValueError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const { code, driverError } = error as { code?: unknown; driverError?: { code?: unknown } };
    const codes = [code, driverError?.code];
    return codes.some((one) => typeof one === 'string' && REFUSED_VALUE_CODES.includes(one));
}
