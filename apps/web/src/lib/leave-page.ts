import { reachQueueEnd } from '@/app/actions/queue-end';

/** Room for a few slow saves. Leaving must not hang on a server that does not answer. */
const LONGEST_WAIT_MS = 5000;

/**
 * Resolves once every Server Action called so far is answered, or after a short limit.
 *
 * A new document drops the actions that are still waiting for their turn, and with them a save the
 * person has just made.
 */
export async function waitForEarlierActions(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, LONGEST_WAIT_MS);
    });
    const answered = reachQueueEnd().catch(() => undefined);
    await Promise.race([answered, limit]);
    clearTimeout(timer);
}

/**
 * Opens an address as a new document, after the saves made on this page.
 *
 * Whoever opens another page during the wait stays there. The answer says whether the address opens.
 */
export async function openDocument(href: string): Promise<boolean> {
    const { pathname } = window.location;
    await waitForEarlierActions();
    const hasGoneElsewhere = window.location.pathname !== pathname;
    if (hasGoneElsewhere) return false;
    window.location.assign(href);
    return true;
}
