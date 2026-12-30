import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { loadNewVersion } from './load-new-version';

const reload = vi.fn();
const oldPage = () =>
    new UnrecognizedActionError('Server Action "abc" was not found on the server.');

describe('a page that was opened before a release', () => {
    beforeEach(() => {
        reload.mockClear();
        sessionStorage.clear();
        vi.useFakeTimers({ now: new Date('2026-12-25T10:00:00Z') });
        vi.stubGlobal('location', { reload });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('is loaded again when the server does not know its action', () => {
        expect(loadNewVersion(oldPage())).toBe(true);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('is loaded again when one of its script files is gone', () => {
        const gone = Object.assign(new Error('Loading chunk 12 failed.'), {
            name: 'ChunkLoadError',
        });

        expect(loadNewVersion(gone)).toBe(true);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('never reloads in a circle, and may do it again for a later release', () => {
        loadNewVersion(oldPage());

        expect(loadNewVersion(oldPage())).toBe(false);
        expect(reload).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(30_000);
        expect(loadNewVersion(oldPage())).toBe(true);
    });

    it('stays for every other error', () => {
        expect(loadNewVersion(new TypeError('Failed to fetch'))).toBe(false);
        expect(reload).not.toHaveBeenCalled();
    });

    it('stays when the browser keeps no note of the reload', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('full');
        });

        expect(loadNewVersion(oldPage())).toBe(false);
        expect(reload).not.toHaveBeenCalled();
    });
});
