/** The route that keeps the language on the account (`app/api/me/language/route.ts`). */
export const KEEP_LANGUAGE_ROUTE = '/api/me/language';

/** The route's answer when the API took too long and the language is not stored. */
const TOO_SLOW_STATUS = 202;

let latestChoice: string | null = null;
let choiceOnItsWay: string | null = null;
let saving: Promise<void> | null = null;
let secondTry: AbortController | null = null;
let listeningForPageHide = false;

interface SendOptions {
    waitLonger?: boolean;
    signal?: AbortSignal;
}

/** Answers whether the API was too slow to store the language. */
async function send(locale: string, { waitLonger, signal }: SendOptions = {}): Promise<boolean> {
    try {
        const response = await fetch(KEEP_LANGUAGE_ROUTE, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ locale, waitLonger }),
            credentials: 'same-origin',
            keepalive: true,
            signal,
        });
        return response.status === TOO_SLOW_STATUS;
    } catch {
        // The page has switched already; the next sign-in stores the language again.
        return false;
    }
}

/** A second try, with more time. A newer choice ends it. */
async function sendOnceMore(locale: string): Promise<void> {
    const thisTry = new AbortController();
    secondTry = thisTry;
    await send(locale, { waitLonger: true, signal: thisTry.signal });
    if (secondTry === thisTry) {
        secondTry = null;
    }
}

/** One save at a time, so two quick switches reach the API in the order they were made. */
async function saveLatestChoice(): Promise<void> {
    while (latestChoice !== null && latestChoice !== choiceOnItsWay) {
        const choice = latestChoice;
        choiceOnItsWay = choice;
        const wasTooSlow = await send(choice);
        const isStillWanted = latestChoice === choice;
        const isTriedAgain = secondTry !== null;
        if (wasTooSlow && isStillWanted && !isTriedAgain) {
            await sendOnceMore(choice);
        }
    }
    saving = null;
    choiceOnItsWay = null;
}

/** The API drops a save that was ended here, so a second try cannot replace a newer choice. */
function endSecondTryFor(newerChoice: string): void {
    if (secondTry === null || newerChoice === choiceOnItsWay) {
        return;
    }
    secondTry.abort();
    secondTry = null;
    choiceOnItsWay = null;
}

/**
 * When the page goes away, nothing is left that could try again. The latest choice is sent at
 * once with more time then, whether it still waits or its first try is on its way.
 */
function sendBeforePageIsGone(): void {
    const isSaving = saving !== null;
    const isTriedAgain = secondTry !== null;
    if (latestChoice === null || !isSaving || isTriedAgain) {
        return;
    }
    choiceOnItsWay = latestChoice;
    void sendOnceMore(latestChoice);
}

function listenForPageHide(): void {
    if (listeningForPageHide) {
        return;
    }
    listeningForPageHide = true;
    window.addEventListener('pagehide', sendBeforePageIsGone);
}

/**
 * Stores the language a person just picked on their account, in the background: a
 * plain request the router knows nothing about, so the page switches at once, whether
 * the save works or not. `keepalive` lets it finish while the page changes. A choice
 * made while a save is on its way waits for it, and only the last one is sent, at the
 * latest when the page goes away. A save the API was too slow for is tried once more.
 */
export function keepLanguage(locale: string): void {
    listenForPageHide();
    latestChoice = locale;
    endSecondTryFor(locale);
    if (saving === null) {
        saving = saveLatestChoice();
    }
}
