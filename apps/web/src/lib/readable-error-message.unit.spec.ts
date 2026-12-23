import { describe, expect, it } from 'vitest';
import { hiddenServerError, hiddenServerRenderError } from './__tests__/hidden-server-error';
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

    it("gives the page's text for any error that carries a digest", () => {
        const error = Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;404'), { digest: 'x1' });
        expect(readableErrorMessage(error, FALLBACK)).toBe(FALLBACK);
    });

    it("gives the page's text for React's text without a digest, or inside another text", () => {
        const minified = new Error('Minified React error #441; visit https://react.dev/errors/441');
        const wrapped = new Error(`Upload failed: ${hiddenServerError().message}`);
        expect(readableErrorMessage(minified, FALLBACK)).toBe(FALLBACK);
        expect(readableErrorMessage(wrapped, FALLBACK)).toBe(FALLBACK);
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
