import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Tooltip } from './tooltip';

function tooltipAt(position: 'left' | 'right' | 'bottom'): HTMLElement {
    render(
        <Tooltip content="Collapse" position={position}>
            <button type="button">Menu</button>
        </Tooltip>,
    );
    return screen.getByRole('tooltip');
}

/** The side menu stands on the right in Arabic and Hebrew: a tooltip on its fixed right leaves the screen. */
it('opens on the far side of its button in the reading direction', () => {
    expect(tooltipAt('right')).toHaveClass('start-full', 'ms-2');
});

it('opens on the near side of its button in the reading direction', () => {
    expect(tooltipAt('left')).toHaveClass('end-full', 'me-2');
});

/** A centred hint of the last button in the header makes the page wider than the phone. */
it('ends with its button when it hangs under the last button of a row', () => {
    render(
        <Tooltip content="Help" position="bottom" align="end">
            <button type="button">?</button>
        </Tooltip>,
    );
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveClass('top-full', 'end-0');
    expect(tooltip).not.toHaveClass('left-1/2');
});

it('stands in the middle of its button without an alignment', () => {
    render(
        <Tooltip content="Help" position="bottom">
            <button type="button">?</button>
        </Tooltip>,
    );
    expect(screen.getByRole('tooltip')).toHaveClass('top-full', 'left-1/2', '-translate-x-1/2');
});

it('stands under the middle of its button', () => {
    expect(tooltipAt('bottom')).toHaveClass('top-full', 'left-1/2', '-translate-x-1/2');
});

/** Centred under the last button of a row, a long text is cut off by the edge of the page. */
it('ends where the last button of a row ends', () => {
    render(
        <Tooltip content="Help" position="bottom" align="end">
            <button type="button">?</button>
        </Tooltip>,
    );
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveClass('top-full', 'end-0');
    expect(tooltip).not.toHaveClass('left-1/2');
});
