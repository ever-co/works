/** The API's code for items, or switches for them, that it could not read from the repository. */
export const ITEMS_UNAVAILABLE = 'items_unavailable';

export interface ItemFileRefusal {
    message?: string;
    code?: string;
}

function readText(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined;
}

/** What a refused export or import says about itself. An answer that is no JSON says nothing. */
export function readItemFileRefusal(body: string): ItemFileRefusal {
    try {
        const parsed = JSON.parse(body) as { message?: unknown; code?: unknown } | null;
        return { message: readText(parsed?.message), code: readText(parsed?.code) };
    } catch {
        return {};
    }
}

/** A download that the server refused, with the code it gave. */
export class DownloadRefusedError extends Error {
    constructor(
        message: string,
        readonly code?: string,
    ) {
        super(message);
        this.name = 'DownloadRefusedError';
    }
}

export function isItemsUnavailable(error: unknown): boolean {
    return error instanceof DownloadRefusedError && error.code === ITEMS_UNAVAILABLE;
}
