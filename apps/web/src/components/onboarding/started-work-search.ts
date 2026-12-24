import type { StartedWork } from './generation-console';

/** Finds a Work by its address; null while it is not there. */
export type FindStartedWork = (slug: string) => Promise<StartedWork | null>;

// A Work appears once its repository was made, which can take up to a minute.
const TRIES = 20;
const WAIT_MS = 3_000;

const findThroughApi: FindStartedWork = async (slug) => {
    const { findStartedWorkAction } = await import('@/app/actions/onboarding/started-work');
    return findStartedWorkAction(slug);
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Looks for a Work whose start was never answered: the page was loaded again meanwhile, or the
 * connection was lost. Asking the API to start again would make a second Work.
 */
export async function waitForStartedWork(
    slug: string,
    find: FindStartedWork = findThroughApi,
): Promise<StartedWork | null> {
    for (let attempt = 1; attempt <= TRIES; attempt += 1) {
        const work = await find(slug).catch(() => null);
        if (work) return work;
        if (attempt < TRIES) await wait(WAIT_MS);
    }
    return null;
}
