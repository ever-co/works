import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Select } from './select';

function openListAt({ top, screenHeight }: { top: number; screenHeight: number }) {
    vi.stubGlobal('innerHeight', screenHeight);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
        top,
        bottom: top + 36,
        left: 16,
        width: 300,
    } as DOMRect);
    render(
        <Select value="a" onValueChange={() => {}}>
            <option value="a">Greenhouse</option>
            <option value="b">Workshop</option>
        </Select>,
    );
    fireEvent.click(screen.getByRole('button'));
    return screen.getByRole('listbox');
}

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('ends above the bottom of a phone held sideways', () => {
    const list = openListAt({ top: 140, screenHeight: 375 });
    expect(list).toHaveStyle({ top: '180px', maxHeight: '187px' });
});

it('stays inside the screen when it opens upwards', () => {
    const list = openListAt({ top: 200, screenHeight: 375 });
    expect(list).toHaveStyle({ bottom: '179px', maxHeight: '188px' });
});

it('keeps its full height where the screen has room', () => {
    const list = openListAt({ top: 140, screenHeight: 900 });
    expect(list).toHaveStyle({ top: '180px', maxHeight: '240px' });
});
