import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { describe, expect, it } from 'vitest';
import { hiddenServerError, hiddenServerRenderError } from './__tests__/hidden-server-error';
import { gatewayPageError, outdatedPageError } from './__tests__/unanswered-action';
import { isHiddenServerError, readableErrorMessage } from './readable-error-message';

const FALLBACK = 'Could not save the Task.';

describe('readableErrorMessage', () => {
    it("keeps the error's own text when it is a real one", () => {
        const error = new Error('Task has 2 open blocker(s)');
        expect(readableErrorMessage(error, FALLBACK)).toBe('Task has 2 open blocker(s)');
    });

    it("gives the page's text for the browser's hidden server-action error", () => {
        expect(readableErrorMessage(hiddenServerError(), FALLBACK)).toBe(FALLBACK);
    });

    it("gives the page's text for the server render's hidden error", () => {
        expect(readableErrorMessage(hiddenServerRenderError(), FALLBACK)).toBe(FALLBACK);
    });

    it("keeps the real text a development build hands over with React's digest", () => {
        const error = Object.assign(new Error('Task has 2 open blocker(s)'), {
            digest: '2213437392',
        });
        expect(readableErrorMessage(error, FALLBACK)).toBe('Task has 2 open blocker(s)');
    });

    it("gives the page's text for Next's redirect and not-found codes", () => {
        const notFound = Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;404'), {
            digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
        });
        const redirect = Object.assign(new Error('NEXT_REDIRECT'), {
            digest: 'NEXT_REDIRECT;replace;/en/works;307;',
        });
        expect(readableErrorMessage(notFound, FALLBACK)).toBe(FALLBACK);
        expect(readableErrorMessage(redirect, FALLBACK)).toBe(FALLBACK);
    });

    it("gives the page's text when the web server's answer can't be read", () => {
        const text = 'An unexpected response was received from the server.';
        const nextFile = createRequire(import.meta.url).resolve(
            'next/dist/client/components/router-reducer/reducers/server-action-reducer',
        );
        expect(readFileSync(nextFile, 'utf8')).toContain(`'${text}'`);

        expect(readableErrorMessage(new Error(text), FALLBACK)).toBe(FALLBACK);
        const wrapped = new Error(`Upload failed: ${text}`);
        expect(readableErrorMessage(wrapped, FALLBACK)).toBe(FALLBACK);
    });

    it("gives the page's text when the page is older than the web server", () => {
        const error = new UnrecognizedActionError(
            'Server Action "4f1c" was not found on the server. \nRead more: https://nextjs.org/docs',
        );
        expect(readableErrorMessage(error, FALLBACK)).toBe(FALLBACK);
    });

    it("gives the page's text for React's text without a digest, or inside another text", () => {
        const minified = new Error('Minified React error #441; visit https://react.dev/errors/441');
        const wrapped = new Error(`Upload failed: ${hiddenServerError().message}`);
        expect(readableErrorMessage(minified, FALLBACK)).toBe(FALLBACK);
        expect(readableErrorMessage(wrapped, FALLBACK)).toBe(FALLBACK);
    });

    it.each([
        ['Node', 'fetch failed'],
        ['Node in the middle of an answer', 'terminated'],
        ['Chrome', 'Failed to fetch'],
        ['Chrome with the host', 'Failed to fetch (app.example.com)'],
        ['Safari', 'Load failed'],
        ['Firefox', 'NetworkError when attempting to fetch resource.'],
    ])("gives the page's text when the connection is lost: %s", (_engine, message) => {
        expect(readableErrorMessage(new TypeError(message), FALLBACK)).toBe(FALLBACK);
    });

    it.each([
        ['a gateway answered with its own page', gatewayPageError()],
        ['the page is older than the web app', outdatedPageError()],
    ])("gives the page's text when a server action got no answer: %s", (_reason, error) => {
        expect(readableErrorMessage(error, FALLBACK)).toBe(FALLBACK);
    });

    it('keeps a message of the API that names a server action', () => {
        const error = new Error('Server Action "deploy" is switched off for this Work');
        expect(readableErrorMessage(error, FALLBACK)).toBe(error.message);
    });

    it('keeps a message of the API that only begins like a lost connection', () => {
        const error = new Error('Failed to fetch the repository: access denied');
        expect(readableErrorMessage(error, FALLBACK)).toBe(
            'Failed to fetch the repository: access denied',
        );
    });

    it("gives the page's text for an empty message", () => {
        expect(readableErrorMessage(new Error(''), FALLBACK)).toBe(FALLBACK);
        expect(readableErrorMessage(new Error('   '), FALLBACK)).toBe(FALLBACK);
    });

    it("gives the page's text for anything that is not an Error", () => {
        expect(readableErrorMessage('Task not found', FALLBACK)).toBe(FALLBACK);
        expect(readableErrorMessage({ message: 'Task not found' }, FALLBACK)).toBe(FALLBACK);
        expect(readableErrorMessage(null, FALLBACK)).toBe(FALLBACK);
        expect(readableErrorMessage(undefined, FALLBACK)).toBe(FALLBACK);
    });

    it('ignores an empty digest', () => {
        const error = Object.assign(new Error('Name already taken'), { digest: '' });
        expect(readableErrorMessage(error, FALLBACK)).toBe('Name already taken');
    });
});

describe('isHiddenServerError', () => {
    it('is true for both hidden forms and false for a real error', () => {
        expect(isHiddenServerError(hiddenServerError())).toBe(true);
        expect(isHiddenServerError(hiddenServerRenderError())).toBe(true);
        expect(isHiddenServerError(new Error('Task has 2 open blocker(s)'))).toBe(false);
        expect(isHiddenServerError('Minified React error #441')).toBe(false);
    });
});
