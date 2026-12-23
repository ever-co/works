/**
 * React's own texts for an error thrown in a server action, as a production build hands it to the
 * page: the browser gets the minified one, a server render the full one. Neither says anything
 * to the person, so the page shows its own text instead.
 */
const REACT_HIDDEN_ERROR_TEXTS = [
    'Minified React error #',
    'An error occurred in the Server Components render.',
] as const;

function hasDigest(error: Error): boolean {
    const digest = (error as { digest?: unknown }).digest;
    return typeof digest === 'string' && digest !== '';
}

function isReactHiddenErrorText(message: string): boolean {
    return REACT_HIDDEN_ERROR_TEXTS.some((text) => message.includes(text));
}

/**
 * True when a production build replaced the error's message: the error carries React's `digest`,
 * or its text is one of React's own. A development build keeps the real message, so this is
 * false there for the same error.
 */
export function isHiddenServerError(error: unknown): boolean {
    if (!(error instanceof Error)) return false;
    if (hasDigest(error)) return true;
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
    return error.message;
}
