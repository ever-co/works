/**
 * What a public read of a published view can answer. `notActive` has one shape for every cause: a
 * link that was replaced, switched off or never existed looks the same to a visitor.
 */
export type SharedViewAnswer<T> =
    | { kind: 'ok'; value: T }
    | { kind: 'notActive' }
    | { kind: 'throttled' }
    | { kind: 'unavailable' };

const NOT_ACTIVE_STATUSES: readonly number[] = [400, 401, 404];
const THROTTLED_STATUS = 429;

export async function readSharedViewAnswer<T>(
    request: Promise<Response>,
): Promise<SharedViewAnswer<T>> {
    try {
        const response = await request;
        if (NOT_ACTIVE_STATUSES.includes(response.status)) return { kind: 'notActive' };
        if (response.status === THROTTLED_STATUS) return { kind: 'throttled' };
        if (!response.ok) return { kind: 'unavailable' };
        return { kind: 'ok', value: (await response.json()) as T };
    } catch {
        return { kind: 'unavailable' };
    }
}
