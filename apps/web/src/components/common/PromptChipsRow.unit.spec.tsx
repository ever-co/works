import { fireEvent, render, screen } from '@testing-library/react';
import { Folder } from 'lucide-react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { PromptChipsRow, type PromptChip } from './PromptChipsRow';

const CHIPS: PromptChip[] = ['work', 'mission', 'idea'].map((value) => ({
    value,
    label: value,
    Icon: Folder,
}));

const ROW = new DOMRect(0, 0, 300, 40);

function readDirection(direction: 'ltr' | 'rtl'): void {
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ direction } as CSSStyleDeclaration);
}

/** The row is 300 px wide and its chips take 600 px. `chip` is where the focused chip stands. */
function renderRow(chip: DOMRect): HTMLElement {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
    ) {
        const isChip = this.getAttribute('role') === 'option';
        return isChip ? chip : ROW;
    });
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <PromptChipsRow chips={CHIPS} value={null} onChange={vi.fn()} testIdPrefix="kind" />
        </NextIntlClientProvider>,
    );
    return screen.getByTestId('kind-chips');
}

beforeEach(() => {
    vi.stubGlobal(
        'ResizeObserver',
        class {
            observe = vi.fn();
            disconnect = vi.fn();
        },
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(600);
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('PromptChipsRow', () => {
    it('brings in the chips past its end, to the left or to the right by the reading direction', () => {
        const track = renderRow(ROW);
        const next = screen.getByTestId('kind-scroll-right');

        expect(next).toHaveClass('end-0');
        fireEvent.click(next);

        expect(track).toHaveStyle({ '--pan': '220px' });
        expect(track).toHaveClass('-translate-x-(--pan)', 'rtl:translate-x-(--pan)');
        expect(screen.getByTestId('kind-scroll-left')).toHaveClass('start-0');
    });

    it('shows a chip past the right edge when it gets the focus', () => {
        readDirection('ltr');
        const track = renderRow(new DOMRect(320, 0, 100, 30));

        fireEvent.focus(screen.getByTestId('kind-idea'));

        expect(track.style.getPropertyValue('--pan')).toBe('160px');
    });

    it('shows a chip past the left edge when it gets the focus on an Arabic page', () => {
        readDirection('rtl');
        const track = renderRow(new DOMRect(-120, 0, 100, 30));

        fireEvent.focus(screen.getByTestId('kind-idea'));

        expect(track.style.getPropertyValue('--pan')).toBe('160px');
    });
});
