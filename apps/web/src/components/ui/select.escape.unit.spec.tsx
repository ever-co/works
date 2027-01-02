import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { Dialog, DialogContent, DialogTitle } from './dialog';
import { Select } from './select';

afterEach(cleanup);

it('takes Escape for the open list first and leaves the next one to the dialog around it', async () => {
    const onOpenChange = vi.fn();
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <Dialog open onOpenChange={onOpenChange}>
                <DialogContent>
                    <DialogTitle>Add a trigger</DialogTitle>
                    <Select value="open" aria-label="State">
                        <option value="open">Open</option>
                        <option value="closed">Closed</option>
                    </Select>
                </DialogContent>
            </Dialog>
        </NextIntlClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'State: Open' }));

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
});
