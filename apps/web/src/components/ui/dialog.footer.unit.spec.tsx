import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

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
