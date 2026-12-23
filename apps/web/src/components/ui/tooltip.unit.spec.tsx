import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Tooltip } from './tooltip';

function tooltipAt(position: 'left' | 'right'): HTMLElement {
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
