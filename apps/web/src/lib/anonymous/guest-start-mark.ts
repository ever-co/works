/**
 * Remembers, for this browser tab, that a guest start succeeded and waits for its session.
 *
 * It stops one thing only: a page that starts a guest, comes back without a session and would
 * start the next guest by itself, until the visitor's hourly limit is used up. A person who comes
 * back with another prompt, or later, or presses "Try again", always gets a real start.
 */
const STORAGE_KEY = 'ew_guest_start_waiting';

/** A page that starts again by itself is back within seconds; after this, it is a person. */
const LOOP_WINDOW_MS = 60_000;

interface GuestStartMark {
    readonly handoff: string;
    readonly at: number;
}

/** Used while the browser refuses `sessionStorage`. */
let markInMemory: string | null = null;

function readHashParam(hash: string, key: string): string | null {
    return new URLSearchParams(hash.replace(/^#/, '')).get(key);
}

/** Tells one arrival from the home page's prompt box from the next one. */
export function handoffOf(hash: string): string {
    return readHashParam(hash, 'corrId') ?? readHashParam(hash, 'prompt') ?? '';
}

function readMark(): GuestStartMark | null {
    let stored = markInMemory;
    try {
        stored = sessionStorage.getItem(STORAGE_KEY) ?? markInMemory;
    } catch {
        /* the copy in memory is all there is */
    }
    if (!stored) return null;
    try {
        return JSON.parse(stored) as GuestStartMark;
    } catch {
        return null;
    }
}

export function markGuestStart(handoff: string): void {
    const mark: GuestStartMark = { handoff, at: Date.now() };
    markInMemory = JSON.stringify(mark);
    try {
        sessionStorage.setItem(STORAGE_KEY, markInMemory);
    } catch {
        /* the copy in memory still stops a loop within this page */
    }
}

export function clearGuestStartMark(): void {
    markInMemory = null;
    try {
        sessionStorage.removeItem(STORAGE_KEY);
    } catch {
        /* nothing was stored */
    }
}

/** Whether a start for this very arrival succeeded a moment ago, and yet there is no session. */
export function cameBackWithoutSession(handoff: string): boolean {
    const mark = readMark();
    if (!mark) return false;
    const sameArrival = mark.handoff === handoff;
    const age = Date.now() - mark.at;
    const justNow = age >= 0 && age < LOOP_WINDOW_MS;
    return sameArrival && justNow;
}
