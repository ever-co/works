import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MatrixSwitch } from './MatrixSwitch';

afterEach(cleanup);

function knobOf(checked: boolean): Element | null {
    render(
        <MatrixSwitch
            label="Work published → Email"
            checked={checked}
            disabled={false}
            row={0}
            col={0}
            tabIndex={0}
            onToggle={() => undefined}
        />,
    );
    return screen.getByRole('checkbox', { name: 'Work published → Email' }).firstElementChild;
}

describe('MatrixSwitch knob in a right-to-left page', () => {
    it('slides leftward to the far end when on', () => {
        expect(knobOf(true)).toHaveClass('translate-x-[19px]', 'rtl:-translate-x-[19px]');
    });

    it('stays inside the track when off', () => {
        expect(knobOf(false)).toHaveClass('translate-x-[3px]', 'rtl:-translate-x-[3px]');
    });
});
