import type {
    SourceBackfillDays,
    SourceBackfillResult,
    SourceBackfillSupport,
} from '@ever-works/contracts';
import { browserApiFetch } from '@/lib/api/browser-api';
import { encodeAddressPart } from '@/lib/utils/address-part';

export interface BackfillAnswer<T> {
    /** 0 when no answer came. */
    status: number;
    /** Only when the request succeeded. */
    data: T | null;
    /** The parsed answer of a request that failed, null when it could not be read. */
    body: unknown;
}

function addressOf(source: string): string {
    return `/api/ingest/sources/${encodeAddressPart(source)}/backfill`;
}

async function askApi<T>(source: string, init?: RequestInit): Promise<BackfillAnswer<T>> {
    let response: Response;
    try {
        response = await browserApiFetch(addressOf(source), init);
    } catch {
        return { status: 0, data: null, body: null };
    }

    const body: unknown = await response.json().catch(() => null);
    const isReadable = response.ok && body !== null;
    if (isReadable) return { status: response.status, data: body as T, body: null };
    return { status: response.status, data: null, body };
}

export function askBackfillSupport(source: string): Promise<BackfillAnswer<SourceBackfillSupport>> {
    return askApi(source);
}

export function bringInOlderItems(
    source: string,
    window: { days: SourceBackfillDays; cursor?: string },
): Promise<BackfillAnswer<SourceBackfillResult>> {
    return askApi(source, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(window),
    });
}
