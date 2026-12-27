import { existsSync } from 'node:fs';
import * as path from 'node:path';
import type { GitFacadeService, GitFacadeUserAuth } from '../facades/git.facade';
import { inTurnOnSharedCheckout } from './shared-checkout.utils';

/** Reads the shared copy of a repository in the folder it is brought up to date in. */
export type CopyReading<T> = {
    git: Pick<GitFacadeService, 'cloneOrPull' | 'getLocalDir'>;
    copy: Parameters<GitFacadeService['cloneOrPull']>[0];
    options: Omit<GitFacadeUserAuth, 'token'>;
    /** `isUpToDate` is false for a copy read as it is, while somebody may still write in it. */
    read: (dir: string, isUpToDate: boolean) => Promise<T>;
};

export type ReadCopy = <T>(reading: CopyReading<T>) => Promise<T>;

/** How long a page waits for its turn before it shows the copy as it is. */
const LONGEST_PAGE_WAIT_MS = 30_000;

type WaitingReader = (pulled: Promise<string>) => Promise<unknown>;

/** The pages that wait for the same turn: they share its pull. */
const waitingPages = new Map<string, WaitingReader[]>();

const checkoutOf = ({ copy, options }: CopyReading<unknown>) => ({
    providerId: options.providerId,
    owner: copy.owner,
    repo: copy.repo,
});

/** Pulls and reads without a turn, for a caller that has the turn already. */
export async function pullAndRead<T>({ git, copy, options, read }: CopyReading<T>): Promise<T> {
    const dir = await git.cloneOrPull(copy, options);
    return read(dir, true);
}

/**
 * Pulls and reads once every task given the same copy before has finished. A pull switches the copy
 * to its main branch, and one that fails removes the folder: without a turn, it takes away the
 * files a save has written and not committed yet.
 */
export function readInTurn<T>(reading: CopyReading<T>): Promise<T> {
    return inTurnOnSharedCheckout(checkoutOf(reading), () => pullAndRead(reading));
}

/** Reads the copy without a pull; one that is not there yet has to be waited for. */
async function readAsItIs<T>(reading: CopyReading<T>): Promise<T> {
    const { providerId, owner, repo } = checkoutOf(reading);
    const dir = await reading.git.getLocalDir(providerId, owner, repo);
    const isCheckedOut = existsSync(path.join(dir, '.git', 'index'));
    if (!isCheckedOut) {
        return readInTurn(reading);
    }
    return reading.read(dir, false);
}

/** The pages waiting for the next turn on the copy with the same access, a new turn if none do. */
function pagesOfNextTurn(reading: CopyReading<unknown>): WaitingReader[] {
    const { git, copy, options } = reading;
    const key = JSON.stringify([copy.owner, copy.repo, options]);
    const waiting = waitingPages.get(key);
    if (waiting) {
        return waiting;
    }
    const pages: WaitingReader[] = [];
    waitingPages.set(key, pages);
    void inTurnOnSharedCheckout(checkoutOf(reading), async () => {
        waitingPages.delete(key);
        if (pages.length === 0) {
            return;
        }
        const pull = async () => git.cloneOrPull(copy, options);
        const pulled = pull();
        await Promise.allSettled(pages.map((readPage) => readPage(pulled)));
    });
    return pages;
}

/**
 * {@link readInTurn} for a page somebody is looking at. The requests of one page share a turn and a
 * pull, and one whose turn has not come after `longestWaitMs` reads the copy as it is.
 */
export function readForPage<T>(
    reading: CopyReading<T>,
    longestWaitMs = LONGEST_PAGE_WAIT_MS,
): Promise<T> {
    const pages = pagesOfNextTurn(reading);
    return new Promise<T>((resolve, reject) => {
        const readPage: WaitingReader = (pulled) => {
            clearTimeout(late);
            const result = pulled.then((dir) => reading.read(dir, true));
            result.then(resolve, reject);
            return result;
        };
        const late = setTimeout(() => {
            pages.splice(pages.indexOf(readPage), 1);
            readAsItIs(reading).then(resolve, reject);
        }, longestWaitMs);
        pages.push(readPage);
    });
}
