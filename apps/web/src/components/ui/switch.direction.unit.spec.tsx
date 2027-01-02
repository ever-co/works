import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Switch } from './switch';

afterEach(cleanup);

function knobOf(checked: boolean): Element | null {
    render(<Switch checked={checked} onChange={() => undefined} />);
    return screen.getByRole('switch').firstElementChild;
}

describe('Switch knob', () => {
    it('moves the knob to the far end when on, leftward in a right-to-left page', () => {
        expect(knobOf(true)).toHaveClass('translate-x-[19px]', 'rtl:-translate-x-[19px]');
    });

    it('keeps the knob inside the track when off in a right-to-left page', () => {
        expect(knobOf(false)).toHaveClass('translate-x-[3px]', 'rtl:-translate-x-[3px]');
    });
});
