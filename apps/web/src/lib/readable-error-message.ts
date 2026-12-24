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

/** True when the error is Next's own redirect or not-found signal: its text is a code. */
function isNextSignal(error: Error): boolean {
    const digest = (error as { digest?: unknown }).digest;
    if (typeof digest !== 'string') return false;
    return digest.startsWith(NEXT_SIGNAL_DIGEST_PREFIX);
}

function isReactHiddenErrorText(message: string): boolean {
    return REACT_HIDDEN_ERROR_TEXTS.some((text) => message.includes(text));
}

/**
 * What `fetch` says when the connection is lost: Node before an answer comes and in the middle of
 * one, then the browser engines. The text is English in every language. Some browsers add the
 * host at the end.
 */
const LOST_CONNECTION_TEXTS = [
    'fetch failed',
    'terminated',
    'Failed to fetch',
    'Load failed',
    'NetworkError when attempting to fetch resource',
] as const;

/** True when a request got no answer at all, so there is no message of the server to show. */
function isLostConnection(error: Error): boolean {
    if (error.name !== 'TypeError') return false;
    return LOST_CONNECTION_TEXTS.some((text) => error.message.startsWith(text));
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
    return error.message;
}
