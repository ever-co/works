import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { Button } from './button';

function classesOf(className?: string): DOMTokenList {
    render(
        <Button variant="ghost" className={className}>
            Disable
        </Button>,
    );
    return screen.getByRole('button', { name: 'Disable' }).classList;
}

describe('a ghost Button that deletes or disables', () => {
    it.each(['text-danger', 'text-destructive'])('stays red in the dark theme with %s', (red) => {
        const classes = classesOf(`gap-1.5 ${red} hover:bg-danger/10`);
        expect(classes).toContain(red);
        expect(classes).toContain(`dark:${red}`);
        expect(classes).not.toContain('dark:text-text-dark');
    });

    it('leaves the dark colour to a caller that names one', () => {
        const classes = classesOf('text-danger dark:text-red-400');
        expect(classes).toContain('dark:text-red-400');
        expect(classes).not.toContain('dark:text-danger');
    });

    it.each([undefined, 'text-text-muted', 'hover:text-danger'])(
        'keeps the colour of the variant for a button with the classes %s',
        (className) => {
            const classes = classesOf(className);
            expect(classes).toContain('dark:text-text-dark');
            expect(classes).not.toContain('dark:text-danger');
        },
    );
});
