/** The route that keeps the language on the account (`app/api/me/language/route.ts`). */
export const KEEP_LANGUAGE_ROUTE = '/api/me/language';

let latestChoice: string | null = null;
let choiceOnItsWay: string | null = null;
let saving: Promise<void> | null = null;
let listeningForPageHide = false;

async function send(locale: string): Promise<void> {
    try {
        await fetch(KEEP_LANGUAGE_ROUTE, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ locale }),
            credentials: 'same-origin',
            keepalive: true,
        });
    } catch {
        // The page has switched already; the next sign-in stores the language again.
    }
}

function hasWaitingChoice(): boolean {
    const isSaving = saving !== null;
    const isNewer = latestChoice !== choiceOnItsWay;
    return isSaving && isNewer;
}

/** One save at a time, so two quick switches reach the API in the order they were made. */
async function saveLatestChoice(): Promise<void> {
    while (latestChoice !== null && latestChoice !== choiceOnItsWay) {
        choiceOnItsWay = latestChoice;
        await send(choiceOnItsWay);
    }
    saving = null;
    choiceOnItsWay = null;
}

/** A choice still waiting when the page goes away is sent at once, or it would be lost. */
function sendWaitingChoice(): void {
    if (latestChoice === null || !hasWaitingChoice()) {
        return;
    }
    choiceOnItsWay = latestChoice;
    void send(latestChoice);
}

function listenForPageHide(): void {
    if (listeningForPageHide) {
        return;
    }
    listeningForPageHide = true;
    window.addEventListener('pagehide', sendWaitingChoice);
}

/**
 * Stores the language a person just picked on their account, in the background: a
 * plain request the router knows nothing about, so the page switches at once, whether
 * the save works or not. `keepalive` lets it finish while the page changes. A choice
 * made while a save is on its way waits for it, and only the last one is sent, at the
 * latest when the page goes away.
 */
export function keepLanguage(locale: string): void {
    listenForPageHide();
    latestChoice = locale;
    if (saving === null) {
        saving = saveLatestChoice();
    }
}
