import { Logger } from '@nestjs/common';

const logger = new Logger('SharedCheckout');

/** The copy of a repository that every caller in the process shares: one folder, no checkout key. */
export type SharedCheckout = { providerId: string; owner: string; repo: string };

/** What names the copy of a Work's data repository. */
export type DataRepositoryOfWork = {
    gitProvider: string;
    getRepoOwner(): string;
    getDataRepo(): string;
};

/** The copy of the Work's data repository that its item calls and its README step share. */
export function dataCheckoutOf(work: DataRepositoryOfWork): SharedCheckout {
    return {
        providerId: work.gitProvider,
        owner: work.getRepoOwner(),
        repo: work.getDataRepo(),
    };
}

/**
 * How long a task holds the copy before the next one starts without it. A git call gives up after
 * five minutes without data (`GIT_HTTP_TIMEOUT_MS` of the git plugin), and a change makes a pull
 * and a push, so a task still running ten minutes after it started is taken for stuck.
 */
const LONGEST_WAIT_MS = 10 * 60_000;

const turns = new Map<string, Promise<void>>();

function ignore(): void {
    return undefined;
}

/** Settles when `turn` does, or after `longestWaitMs` with a warning, whichever comes first. */
function endOfTurn(turn: Promise<void>, longestWaitMs: number, copy: string): Promise<void> {
    return new Promise((resolve) => {
        const late = setTimeout(() => {
            logger.warn(
                `A change of ${copy} has held its shared copy for over ${longestWaitMs} ms: the next one starts without waiting for it.`,
            );
            resolve();
        }, longestWaitMs);
        late.unref();
        void turn.then(() => {
            clearTimeout(late);
            resolve();
        });
    });
}

/**
 * Run `task` once every task given the same shared copy before it has finished, failed ones
 * included. A task that writes, commits and pushes in the shared copy, or takes a refused commit
 * back there, then never meets files another task has written and not committed yet, and the copy
 * is never switched to another branch under it. Tasks for other copies run at the same time. A task
 * still running `longestWaitMs` after it started no longer holds up the one after it; the time of
 * each task counts from its own start, so tasks waiting behind a long queue still run one by one.
 */
export async function inTurnOnSharedCheckout<T>(
    checkout: SharedCheckout,
    task: () => Promise<T>,
    longestWaitMs = LONGEST_WAIT_MS,
): Promise<T> {
    const name = [checkout.providerId, checkout.owner, checkout.repo].join('\0');
    const copy = `${checkout.owner}/${checkout.repo}`;
    const before = turns.get(name) ?? Promise.resolve();
    const run = before.then(task);
    const done = before.then(() => endOfTurn(run.then(ignore, ignore), longestWaitMs, copy));
    turns.set(name, done);
    try {
        return await run;
    } finally {
        if (turns.get(name) === done) {
            turns.delete(name);
        }
    }
}
