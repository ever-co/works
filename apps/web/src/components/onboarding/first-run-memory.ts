import type { StartedWork } from './generation-console';
import type { HandoffWorkKind } from './prompt-handoff';

const STORAGE_KEY = 'ew_onboarding_first_run';

/**
 * What /onboarding needs to go on after a reload or Back: the prompt leaves the address as soon as
 * the page has read it. Kept per browser tab, and only for the account it belongs to.
 */
export interface FirstRun {
    readonly accountId: string;
    readonly prompt: string;
    /** The chip picked on the home page. */
    readonly kind?: HandoffWorkKind;
    /** The same for every try of one prompt: the API goes on with the Work of an earlier try. */
    readonly correlationId: string;
    /** The generation was asked for once, so it never starts by itself again. */
    readonly tried?: boolean;
    /** The address of the Work that was asked for, for as long as the server has not answered. */
    readonly askedSlug?: string;
    readonly work?: StartedWork;
    readonly startedAt?: string;
    /** The person was taken to the Work already, so Back does not take them there again. */
    readonly opened?: boolean;
}

function isFirstRun(value: unknown): value is FirstRun {
    const run = value as Partial<FirstRun> | null;
    const texts = [run?.accountId, run?.prompt, run?.correlationId];
    return texts.every((text) => typeof text === 'string' && text !== '');
}

function read(): FirstRun | null {
    try {
        const value: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
        return isFirstRun(value) ? value : null;
    } catch {
        return null;
    }
}

export function saveFirstRun(run: FirstRun): void {
    try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(run));
    } catch {
        // Private mode or a full store: the page works, a reload just starts over.
    }
}

export function forgetFirstRun(): void {
    try {
        sessionStorage.removeItem(STORAGE_KEY);
    } catch {
        // Nothing could be kept there either.
    }
}

/** The run this tab was busy with. One of another account is removed, never shown. */
export function readFirstRun(accountId: string): FirstRun | null {
    const run = read();
    if (!run) return null;
    if (run.accountId === accountId) return run;
    forgetFirstRun();
    return null;
}

/** Changes the kept run, if there is one. */
export function updateFirstRun(changes: Partial<FirstRun>): void {
    const run = read();
    if (run) saveFirstRun({ ...run, ...changes });
}
