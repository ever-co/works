import { isLostConnection } from './no-answer-error';

/**
 * React's own texts for an error thrown in a server action, as a production build hands it to the
 * page: the browser gets the minified one, a server render the full one. Neither says anything
 * to the person, so the page shows its own text instead.
 */
const REACT_HIDDEN_ERROR_TEXTS = [
    'Minified React error #',
    'An error occurred in the Server Components render.',
] as const;

/**
 * Next's texts for a server action the web app did not answer: something in front of it did, or
 * the page was opened before a new version. English in every language.
 */
const NEXT_UNANSWERED_ACTION_TEXTS = [
    /^An unexpected response was received from the server\.$/,
    /^Server Action "[^"]*" was not found on the server\./,
] as const;

/** The `digest` of a `redirect()` or `notFound()` thrown on the server starts with this. */
const NEXT_SIGNAL_DIGEST_PREFIX = 'NEXT_';

/** True when the error is Next's own redirect or not-found signal: its text is a code. */
function isNextSignal(error: Error): boolean {
    const digest = (error as { digest?: unknown }).digest;
    if (typeof digest !== 'string') return false;
    return digest.startsWith(NEXT_SIGNAL_DIGEST_PREFIX);
}

function isReactHiddenErrorText(message: string): boolean {
    return REACT_HIDDEN_ERROR_TEXTS.some((text) => message.includes(text));
}

function isUnansweredActionText(message: string): boolean {
    return NEXT_UNANSWERED_ACTION_TEXTS.some((text) => text.test(message));
}

/**
 * True when the error's text says nothing to the person: a production build replaced it with one
 * of React's own, or it is Next's redirect or not-found code. A development build keeps the real
 * message and sets a `digest` too, so a digest alone does not hide anything.
 */
export function isHiddenServerError(error: unknown): boolean {
    if (!(error instanceof Error)) return false;
    if (isNextSignal(error)) return true;
    return isReactHiddenErrorText(error.message);
}

/**
 * The text to show for a caught error: its own message when that is a real one, else `fallback`,
 * the page's own translated text. Use it wherever a component shows a caught error, never
 * `error.message`: a server action's error reaches the page with React's text in place of its
 * message in a production build.
 */
export function readableErrorMessage(error: unknown, fallback: string): string {
    if (!(error instanceof Error)) return fallback;
    if (error.message.trim() === '') return fallback;
    if (isHiddenServerError(error)) return fallback;
    if (isLostConnection(error)) return fallback;
    if (isUnansweredActionText(error.message)) return fallback;
    return error.message;
}
