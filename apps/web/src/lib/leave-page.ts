import { reachQueueEnd } from '@/app/actions/queue-end';
import { opensInThisTab } from './opens-in-this-tab';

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

function isJumpOnThisPage(link: HTMLAnchorElement): boolean {
    const page = window.location.href.split('#')[0];
    return link.href.startsWith(`${page}#`);
}

/** Calls back when the person clicks a link to another address, until the returned function is called. */
function onOtherLink(href: string, callback: () => void): () => void {
    const ownAddress = new URL(href, window.location.href).href;
    const listener = (event: MouseEvent) => {
        if (!(event.target instanceof Element)) return;
        const link = event.target.closest<HTMLAnchorElement>('a[href]');
        if (link === null || link.href === ownAddress) return;
        if (isJumpOnThisPage(link)) return;
        if (opensInThisTab(event, link)) callback();
    };
    document.addEventListener('click', listener, true);
    return () => document.removeEventListener('click', listener, true);
}

/**
 * Opens an address as a new document, after the saves made on this page.
 *
 * Whoever goes to another page during the wait stays there. The answer says whether the address opens,
 * and comes at once after a click on another link, so that a further click on the first one counts.
 * The click counts by itself, because the browser shows the address of the other page only later. A
 * page change alone does not say who made it: a save that is done may open a page of its own.
 */
export async function openDocument(href: string): Promise<boolean> {
    const { pathname } = window.location;
    let stopListening = () => {};
    const otherLink = new Promise<boolean>((resolve) => {
        stopListening = onOtherLink(href, () => resolve(true));
    });
    const endOfWait = waitForEarlierActions().then(() => false);
    const hasChosenOtherLink = await Promise.race([otherLink, endOfWait]);
    stopListening();
    const isOnOtherPage = window.location.pathname !== pathname;
    if (hasChosenOtherLink || isOnOtherPage) return false;
    window.location.assign(href);
    return true;
}
