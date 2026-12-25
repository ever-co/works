import { unstable_isUnrecognizedActionError } from 'next/navigation';

const STORAGE_KEY = 'ew_new_version_loaded_at';

/** While a release rolls out, a reload may reach a server of the old version once more. */
const SECOND_TRY_AFTER_MS = 30_000;

/** Never settles: for a caller whose page is about to be replaced. */
export const PAGE_IS_LEAVING = new Promise<never>(() => undefined);

/** The page is older than the server: its actions, or the script files it loads later, are gone. */
function isOfOldVersion(error: unknown): boolean {
    const isMissingFile = error instanceof Error && error.name === 'ChunkLoadError';
    return isMissingFile || unstable_isUnrecognizedActionError(error);
}

/** Whether the page may load again. Without a place to note it, it may not: it could go on for ever. */
function noteReload(): boolean {
    try {
        const last = Number(sessionStorage.getItem(STORAGE_KEY));
        if (Date.now() - last < SECOND_TRY_AFTER_MS) return false;
        sessionStorage.setItem(STORAGE_KEY, String(Date.now()));
        return true;
    } catch {
        return false;
    }
}

/**
 * Loads the page again when `error` says that a release has replaced the version it came from:
 * nothing on it works any more, and trying again cannot help. Answers `false` for every other error,
 * and right after such a reload, so that the page then says what went wrong.
 */
export function loadNewVersion(error: unknown): boolean {
    if (!isOfOldVersion(error) || !noteReload()) return false;
    window.location.reload();
    return true;
}
