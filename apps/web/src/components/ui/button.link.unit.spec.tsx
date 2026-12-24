import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { Button } from './button';

const onFollow = vi.fn((event: React.MouseEvent) => event.preventDefault());

function plansLink() {
    return (
        <a href="/plans" onClick={onFollow} data-testid="plans">
            See plans
        </a>
    );
}

afterEach(() => {
    onFollow.mockClear();
});

describe('a Button with a link inside', () => {
    it('is the link itself, so its whole area can be clicked', () => {
        const { container } = render(
            <Button asChild size="sm" className="wide">
                {plansLink()}
            </Button>,
        );
        const link = screen.getByRole('link', { name: 'See plans' });

        expect(container.firstElementChild).toBe(link);
        expect(container.querySelector('button')).toBeNull();
        expect(link.className).toContain('h-8');
        expect(link.className).toContain('wide');
        expect(link.getAttribute('data-testid')).toBe('plans');

        fireEvent.click(link);
        expect(onFollow).toHaveBeenCalledTimes(1);
    });

    it.each([{ disabled: true }, { loading: true }])('cannot be followed with %o', (state) => {
        render(
            <Button asChild {...state}>
                {plansLink()}
            </Button>,
        );
        const link = screen.getByRole('link', { name: 'See plans' });

        const goesOn = fireEvent.click(link);

        expect(goesOn).toBe(false);
        expect(onFollow).not.toHaveBeenCalled();
        expect(link.getAttribute('aria-disabled')).toBe('true');
        expect(link.tabIndex).toBe(-1);
    });

    it('stays a button without asChild', () => {
        render(<Button>Save</Button>);
        expect(screen.getByRole('button', { name: 'Save' }).tagName).toBe('BUTTON');
    });
});
