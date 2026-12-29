import { vi } from 'vitest';

/**
 * An `IntersectionObserver` that answers. The shared test setup installs one
 * that never reports, so nothing would ever count as on screen.
 *
 * Returns `show`, which reports the observed elements as on screen.
 */
export function stubScreenObserver(startsOnScreen = true): () => void {
    const reports = new Set<() => void>();

    class ScreenObserver {
        private readonly report: () => void;

        constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
            this.report = () => callback([{ isIntersecting: true }]);
        }

        observe() {
            reports.add(this.report);
            if (startsOnScreen) this.report();
        }

        disconnect() {
            reports.delete(this.report);
        }
    }

    vi.stubGlobal('IntersectionObserver', ScreenObserver);
    return () => [...reports].forEach((report) => report());
}
