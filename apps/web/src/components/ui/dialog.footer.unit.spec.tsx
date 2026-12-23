import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { Button } from './button';
import { DialogFooter } from './dialog';

it('takes a second line for buttons a narrow dialog has no room for', () => {
    render(
        <DialogFooter>
            <button>Cancel</button>
            <button>Use the default list</button>
            <button>Save</button>
        </DialogFooter>,
    );

    const footer = screen.getByText('Cancel').parentElement;
    expect(footer).toHaveClass('flex-wrap', 'justify-end');
});

it('breaks the label of a button that is wider than its dialog', () => {
    render(
        <DialogFooter>
            <Button>Das Häkchen löschen und die Standardliste verwenden</Button>
        </DialogFooter>,
    );

    const button = screen.getByRole('button');
    expect(button.closest('[data-dialog-footer]')).not.toBeNull();
    expect(button).toHaveClass(
        'in-data-dialog-footer:max-w-full',
        'in-data-dialog-footer:whitespace-normal',
        'in-data-dialog-footer:h-auto',
        'in-data-dialog-footer:min-h-9',
    );
});
