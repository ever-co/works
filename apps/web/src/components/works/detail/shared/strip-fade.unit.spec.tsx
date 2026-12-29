import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { hiddenSides } from './strip-fade';
import { useActiveTabInView } from './use-active-tab-in-view';

/** jsdom lays nothing out, so the strip gets the widths a browser would give it. */
function layOut(strip: HTMLElement, scrollWidth: number, scrollLeft = 0) {
    Object.defineProperty(strip, 'clientWidth', { value: 600, configurable: true });
    Object.defineProperty(strip, 'scrollWidth', { value: scrollWidth, configurable: true });
    strip.scrollLeft = scrollLeft;
}

function makeStrip(scrollWidth: number, scrollLeft = 0): HTMLElement {
    const strip = document.createElement('div');
    layOut(strip, scrollWidth, scrollLeft);
    return strip;
}

function Strip() {
    const stripRef = useActiveTabInView<HTMLDivElement>('/a', '/a /b');
    return (
        <div ref={stripRef} data-testid="strip">
            <a href="/a" aria-current="page">
                A
            </a>
            <a href="/b">B</a>
        </div>
    );
}

describe('hiddenSides', () => {
    it('names no side while every tab fits', () => {
        expect(hiddenSides(makeStrip(600))).toEqual({ left: false, right: false });
        expect(hiddenSides(makeStrip(601))).toEqual({ left: false, right: false });
    });

    it('names the side that has more', () => {
        expect(hiddenSides(makeStrip(900, 0))).toEqual({ left: false, right: true });
        expect(hiddenSides(makeStrip(900, 100))).toEqual({ left: true, right: true });
        expect(hiddenSides(makeStrip(900, 300))).toEqual({ left: true, right: false });
    });

    it('does so in a right-to-left page, where the scroll position counts down', () => {
        const strip = makeStrip(900, 0);
        strip.style.direction = 'rtl';
        document.body.append(strip);

        expect(hiddenSides(strip)).toEqual({ left: true, right: false });

        strip.scrollLeft = -300;
        expect(hiddenSides(strip)).toEqual({ left: false, right: true });
        strip.remove();
    });
});

describe('useActiveTabInView', () => {
    it('marks the side that has more, and again when the strip is scrolled', () => {
        render(<Strip />);
        const strip = screen.getByTestId('strip');
        expect(strip).not.toHaveAttribute('data-more-right');

        layOut(strip, 900);
        act(() => {
            fireEvent.scroll(strip);
        });
        expect(strip).toHaveAttribute('data-more-right');
        expect(strip).not.toHaveAttribute('data-more-left');

        strip.scrollLeft = 300;
        act(() => {
            fireEvent.scroll(strip);
        });
        expect(strip).not.toHaveAttribute('data-more-right');
        expect(strip).toHaveAttribute('data-more-left');
    });
});
