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

/** The `digest` of a `redirect()` or `notFound()` thrown on the server starts with this. */
const NEXT_SIGNAL_DIGEST_PREFIX = 'NEXT_';

/** What Next says when it can't read the web server's answer to a server action. */
const UNREADABLE_ANSWER_TEXT = 'An unexpected response was received from the server.';

/** Next's error for a page that is older than the web server: its text is meant for a developer. */
const OLD_PAGE_ERROR_NAME = 'UnrecognizedActionError';

/** True when the error is Next's own redirect or not-found signal: its text is a code. */
function isNextSignal(error: Error): boolean {
    const digest = (error as { digest?: unknown }).digest;
    if (typeof digest !== 'string') return false;
    return digest.startsWith(NEXT_SIGNAL_DIGEST_PREFIX);
}

function isReactHiddenErrorText(message: string): boolean {
    return REACT_HIDDEN_ERROR_TEXTS.some((text) => message.includes(text));
}

/** True when a server action got no answer that Next could use. */
function isNextActionError(error: Error): boolean {
    if (error.name === OLD_PAGE_ERROR_NAME) return true;
    return error.message.includes(UNREADABLE_ANSWER_TEXT);
}

/**
 * True when the error's text says nothing to the person: a production build replaced it with one
 * of React's own, or it is Next's text for a failed action, or its redirect or not-found code. A
 * development build keeps the real message and sets a `digest` too, so a digest alone does not
 * hide anything.
 */
export function isHiddenServerError(error: unknown): boolean {
    if (!(error instanceof Error)) return false;
    if (isNextSignal(error)) return true;
    if (isNextActionError(error)) return true;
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
    return error.message;
}
