import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type { Work } from '@/lib/api';

let pathname = '/works/w1/settings';

vi.mock('next-intl', () => ({
    useTranslations: (ns: string) => (key: string) => `${ns}.${key}`,
}));
vi.mock('@/i18n/navigation', () => ({
    usePathname: () => pathname,
    Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
        <a href={typeof href === 'string' ? href : ''} {...rest}>
            {children}
        </a>
    ),
}));
vi.mock('./WorkDetailContext', () => ({
    useWorkDetail: () => ({ config: null }),
    useWorkPermissions: () => ({
        canGenerate: true,
        canAccessSettings: true,
        canDeploy: true,
    }),
}));

import { WorkTabs } from './WorkTabs';

const SETTINGS_LABEL = 'dashboard.workDetail.tabs.settings';

interface Bounds {
    left: number;
    right: number;
}

/**
 * jsdom lays nothing out, so the strip and the active tab get the boxes a
 * browser would give them: the strip is the visible part of the row, the
 * active tab is wherever the long label pushed it.
 */
const layout: { strip: Bounds; activeTab: Bounds } = {
    strip: { left: 0, right: 600 },
    activeTab: { left: 0, right: 0 },
};

function rect(bounds: Bounds): DOMRect {
    const width = bounds.right - bounds.left;
    return {
        left: bounds.left,
        right: bounds.right,
        x: bounds.left,
        width,
        top: 0,
        bottom: 44,
        y: 0,
        height: 44,
        toJSON: () => ({}),
    };
}

function isStrip(element: Element): boolean {
    return element.parentElement?.tagName === 'NAV';
}

function isActiveTab(element: Element): boolean {
    return element.getAttribute('href') === pathname;
}

let resizeCallbacks: Array<() => void> = [];

class CapturingResizeObserver {
    constructor(callback: () => void) {
        resizeCallbacks.push(callback);
    }
    observe() {}
    unobserve() {}
    disconnect() {}
}

function stripOf(): HTMLElement {
    const nav = screen.getByRole('navigation');
    return nav.firstElementChild as HTMLElement;
}

function makeWork(): Work {
    return { id: 'w1', name: 'Platform', kind: 'default' } as unknown as Work;
}

beforeEach(() => {
    pathname = '/works/w1/settings';
    layout.strip = { left: 0, right: 600 };
    resizeCallbacks = [];
    vi.stubGlobal('ResizeObserver', CapturingResizeObserver);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
    ) {
        if (isStrip(this)) {
            return rect(layout.strip);
        }
        if (isActiveTab(this)) {
            return rect(layout.activeTab);
        }
        return rect({ left: 0, right: 0 });
    });
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('WorkTabs keeps the active tab readable in a strip that overflows', () => {
    it('scrolls the strip so an active tab past its end shows its whole label', () => {
        // A long label (German "Einstellungen") leaves only the icon inside.
        layout.activeTab = { left: 580, right: 720 };

        render(<WorkTabs work={makeWork()} />);

        expect(stripOf().scrollLeft).toBe(120);
    });

    it('scrolls back when the active tab starts before the visible part', () => {
        layout.activeTab = { left: 100, right: 220 };
        const { rerender } = render(<WorkTabs work={makeWork()} />);
        // The row was scrolled to its end, then Overview, now 80px past the
        // start edge, becomes the active tab.
        stripOf().scrollLeft = 300;
        pathname = '/works/w1';
        layout.activeTab = { left: -80, right: 40 };

        rerender(<WorkTabs work={makeWork()} />);

        expect(stripOf().scrollLeft).toBe(220);
    });

    it('leaves the strip where it is when the active tab already fits', () => {
        layout.activeTab = { left: 100, right: 220 };

        render(<WorkTabs work={makeWork()} />);

        expect(stripOf().scrollLeft).toBe(0);
    });

    it('reveals the active tab again when the strip narrows after the page opened', () => {
        layout.activeTab = { left: 450, right: 590 };
        render(<WorkTabs work={makeWork()} />);
        expect(stripOf().scrollLeft).toBe(0);

        // The chat panel docks beside the page: the strip loses 200px.
        layout.strip = { left: 0, right: 400 };
        act(() => {
            resizeCallbacks.forEach((callback) => callback());
        });

        expect(stripOf().scrollLeft).toBe(190);
    });

    it('marks only the active tab as the current page', () => {
        layout.activeTab = { left: 100, right: 220 };

        render(<WorkTabs work={makeWork()} />);

        const current = screen
            .getAllByRole('link')
            .filter((link) => link.getAttribute('aria-current') === 'page');
        expect(current).toHaveLength(1);
        expect(current[0]).toHaveTextContent(SETTINGS_LABEL);
    });
});
