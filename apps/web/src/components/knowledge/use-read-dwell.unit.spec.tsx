import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { KB_LIBRARY_READ_DWELL_MS } from '@ever-works/contracts';
import { stubScreenObserver } from './__tests__/screen-observer';
import { useReadDwell, type ReadDwellVersion } from './use-read-dwell';

const onRead = vi.fn();
let settle: () => void = () => undefined;
let tabState: DocumentVisibilityState = 'visible';

function Reader({ version }: { version: ReadDwellVersion | null }) {
    const ref = useRef<HTMLDivElement | null>(null);
    const settleMark = useReadDwell(ref, version, onRead);
    return (
        <div ref={ref}>
            <button type="button" onClick={settleMark} ref={() => void (settle = settleMark)} />
        </div>
    );
}

const version = (overrides: Partial<ReadDwellVersion> = {}): ReadDwellVersion => ({
    documentId: 'doc-1',
    revision: 2,
    isRead: false,
    ...overrides,
});

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

function switchTab(state: DocumentVisibilityState) {
    tabState = state;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
}

beforeEach(() => {
    vi.useFakeTimers();
    onRead.mockReset();
    tabState = 'visible';
    stubScreenObserver();
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => tabState);
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('useReadDwell', () => {
    it('fires once after two seconds, whatever renders or tab changes follow', () => {
        const { rerender } = render(<Reader version={version()} />);
        wait(KB_LIBRARY_READ_DWELL_MS - 1);
        expect(onRead).not.toHaveBeenCalled();

        wait(1);
        expect(onRead).toHaveBeenCalledTimes(1);

        rerender(<Reader version={version()} />);
        switchTab('hidden');
        switchTab('visible');
        wait(KB_LIBRARY_READ_DWELL_MS * 3);
        expect(onRead).toHaveBeenCalledTimes(1);
    });

    it('does not fire when the person leaves before the two seconds are over', () => {
        const { unmount } = render(<Reader version={version()} />);
        wait(KB_LIBRARY_READ_DWELL_MS - 1);
        unmount();
        wait(KB_LIBRARY_READ_DWELL_MS);
        expect(onRead).not.toHaveBeenCalled();
    });

    it('does not count time in a background tab', () => {
        render(<Reader version={version()} />);
        wait(1500);
        switchTab('hidden');
        wait(60_000);
        expect(onRead).not.toHaveBeenCalled();

        switchTab('visible');
        wait(KB_LIBRARY_READ_DWELL_MS);
        expect(onRead).toHaveBeenCalledTimes(1);
    });

    it('waits until the document is on screen, then counts the two seconds', () => {
        const show = stubScreenObserver(false);
        render(<Reader version={version()} />);
        wait(60_000);
        expect(onRead).not.toHaveBeenCalled();

        act(() => show());
        wait(KB_LIBRARY_READ_DWELL_MS);
        expect(onRead).toHaveBeenCalledTimes(1);
    });

    it('asks nothing for a version already read, and marks the next one at once', () => {
        const { rerender } = render(<Reader version={version({ isRead: true })} />);
        wait(KB_LIBRARY_READ_DWELL_MS * 2);
        expect(onRead).not.toHaveBeenCalled();

        // The person saved: the same page now shows revision 3.
        rerender(<Reader version={version({ revision: 3 })} />);
        expect(onRead).toHaveBeenCalledTimes(1);
    });

    it('leaves a mark alone that the person took back', () => {
        const { rerender } = render(<Reader version={version({ isRead: true })} />);
        settle();
        rerender(<Reader version={version({ isRead: false })} />);
        wait(KB_LIBRARY_READ_DWELL_MS * 2);
        expect(onRead).not.toHaveBeenCalled();
    });

    it('starts again for another document', () => {
        const { rerender } = render(<Reader version={version()} />);
        wait(KB_LIBRARY_READ_DWELL_MS);
        rerender(<Reader version={version({ documentId: 'doc-2', revision: 1 })} />);
        expect(onRead).toHaveBeenCalledTimes(1);
        wait(KB_LIBRARY_READ_DWELL_MS);
        expect(onRead).toHaveBeenCalledTimes(2);
    });
});
