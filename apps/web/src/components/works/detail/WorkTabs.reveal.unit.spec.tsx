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
import { STRIP_FADE_CLASSES } from './shared/strip-fade';

const SETTINGS_LABEL = 'dashboard.workDetail.tabs.settings';

interface Bounds {
    left: number;
    right: number;
}

/**
 * jsdom lays nothing out, so the strip and the active tab get the boxes a
 * browser would give them: the strip is the visible part of the row, the
 * active tab is wherever the long label pushed it. The strip and the active
 * tab are the only boxes the row reads.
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

/** The shared prototype of every element with this tag. */
function prototypeOf(tagName: string): Element {
    return Object.getPrototypeOf(document.createElement(tagName)) as Element;
}

let resizeCallbacks: (() => void)[] = [];
let observedElements: Element[] = [];

class CapturingResizeObserver {
    unobserve = vi.fn();
    disconnect = vi.fn();

    constructor(callback: () => void) {
        resizeCallbacks.push(callback);
    }

    observe(element: Element) {
        observedElements.push(element);
    }
}

function findStrip(): Element {
    const strip = screen.getByRole('navigation').firstElementChild;
    if (!strip) {
        throw new Error('The tab strip is not rendered');
    }
    return strip;
}

function makeWork(kind = 'default'): Work {
    return { id: 'w1', name: 'Platform', kind } as unknown as Work;
}

beforeEach(() => {
    pathname = '/works/w1/settings';
    layout.strip = { left: 0, right: 600 };
    resizeCallbacks = [];
    observedElements = [];
    vi.stubGlobal('ResizeObserver', CapturingResizeObserver);
    vi.spyOn(prototypeOf('div'), 'getBoundingClientRect').mockImplementation(() =>
        rect(layout.strip),
    );
    vi.spyOn(prototypeOf('a'), 'getBoundingClientRect').mockImplementation(() =>
        rect(layout.activeTab),
    );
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

        expect(findStrip().scrollLeft).toBe(120);
    });

    it('scrolls back when the active tab starts before the visible part', () => {
        layout.activeTab = { left: 100, right: 220 };
        const { rerender } = render(<WorkTabs work={makeWork()} />);
        // The row was scrolled to its end, then Overview, now 80px past the
        // start edge, becomes the active tab.
        findStrip().scrollLeft = 300;
        pathname = '/works/w1';
        layout.activeTab = { left: -80, right: 40 };

        rerender(<WorkTabs work={makeWork()} />);

        expect(findStrip().scrollLeft).toBe(220);
    });

    it('leaves the strip where it is when the active tab already fits', () => {
        layout.activeTab = { left: 100, right: 220 };

        render(<WorkTabs work={makeWork()} />);

        expect(findStrip().scrollLeft).toBe(0);
    });

    it('reveals the active tab again when the strip narrows after the page opened', () => {
        layout.activeTab = { left: 450, right: 590 };
        render(<WorkTabs work={makeWork()} />);
        expect(findStrip().scrollLeft).toBe(0);

        // The chat panel docks beside the page: the strip loses 200px.
        layout.strip = { left: 0, right: 400 };
        act(() => {
            for (const callback of resizeCallbacks) {
                callback();
            }
        });

        expect(findStrip().scrollLeft).toBe(190);
    });

    it('reveals the active tab again when a tab shows up before it', () => {
        layout.activeTab = { left: 450, right: 590 };
        const { rerender } = render(<WorkTabs work={makeWork('app')} />);
        expect(findStrip().scrollLeft).toBe(0);

        // The Upstream tab appears once the relation is known and pushes
        // Settings past the end of the strip.
        layout.activeTab = { left: 560, right: 700 };
        rerender(<WorkTabs work={makeWork('app')} appRelation="fork" />);

        expect(findStrip().scrollLeft).toBe(100);
    });

    it('watches the active tab, whose width changes when a late font loads', () => {
        layout.activeTab = { left: 100, right: 220 };

        render(<WorkTabs work={makeWork()} />);

        const activeTab = screen.getByText(SETTINGS_LABEL).closest('a');
        expect(observedElements).toContain(activeTab);
    });

    it('fades the side that has more, and keeps the active tab clear of the fade', () => {
        vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(600);
        vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(900);
        // A browser moves the tab as the strip scrolls.
        vi.spyOn(prototypeOf('a'), 'getBoundingClientRect').mockImplementation(() => {
            const scrolled = findStrip().scrollLeft;
            return rect({ left: 480 - scrolled, right: 620 - scrolled });
        });

        render(<WorkTabs work={makeWork()} />);

        expect(findStrip()).toHaveClass(...STRIP_FADE_CLASSES.split(' '));
        expect(findStrip()).toHaveAttribute('data-more-right');
        // 20px to show it whole, and the 32px the fade takes.
        expect(findStrip().scrollLeft).toBe(52);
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
