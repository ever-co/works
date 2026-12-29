import { API_URL } from '@/lib/constants';
import { getAuthAccessCookie } from '@/lib/auth/cookies';

export interface ItemFileSettings {
    export_enabled?: boolean;
    import_enabled?: boolean;
    import_max_rows?: number;
    /** The settings could not be read, so a missing switch does not mean "switched off". */
    unavailable?: boolean;
}

const NOT_KNOWN: ItemFileSettings = { unavailable: true };

/** The person may not ask. That is an answer: nothing is wrong with the reading. */
const REFUSED_STATUSES = [401, 403, 404];

/**
 * Asks the API whether the export or the import of items is switched on. Never throws. No answer
 * and a failed one say `unavailable`, so a button that was there yesterday does not disappear.
 */
export async function readItemFileSettings(
    workId: string,
    route: 'export-items' | 'import-items',
): Promise<ItemFileSettings> {
    const token = await getAuthAccessCookie();
    const headers = new Headers();
    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }

    try {
        const answer = await fetch(`${API_URL}/works/${workId}/${route}/settings`, {
            method: 'GET',
            headers,
            cache: 'no-store',
        });
        if (REFUSED_STATUSES.includes(answer.status)) {
            return {};
        }
        if (!answer.ok) {
            return NOT_KNOWN;
        }
        const settings = (await answer.json()) as ItemFileSettings | null;
        return settings ?? NOT_KNOWN;
    } catch {
        return NOT_KNOWN;
    }
}
