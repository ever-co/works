/**
 * Test fixtures: a server action's rejection as a production build hands it to the page, with
 * React's text in place of the message (`react-server-dom-*-client.*.production.js`, Next 16.5).
 * A spec that rejects with a plain `new Error('reason')` stays green whatever the page shows,
 * because a development build keeps the message.
 */

/** In the browser. */
export function hiddenServerError(): Error {
    const error = new Error(
        'Minified React error #441; visit https://react.dev/errors/441 for the full message or use the non-minified dev environment for full errors and additional helpful warnings.',
    );
    Object.assign(error, { digest: '1712345678' });
    return error;
}

/** In a server render. */
export function hiddenServerRenderError(): Error {
    const error = new Error(
        'An error occurred in the Server Components render. The specific message is omitted in production builds to avoid leaking sensitive details. A digest property is included on this error instance which may provide additional details about the nature of the error.',
    );
    Object.assign(error, { digest: '2854398112' });
    return error;
}
