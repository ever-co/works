import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { DialogClose } from './dialog';

function renderClose(locale: string) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <div dir={locale === 'ar' ? 'rtl' : 'ltr'}>
                <DialogClose onClose={vi.fn()} />
            </div>
        </NextIntlClientProvider>,
    );
}

describe('DialogClose', () => {
    afterEach(() => cleanup());

    it('sits at the end of the line so a right-to-left title starts clear of it', () => {
        renderClose('ar');

        const close = screen.getByRole('button');
        expect(close).toHaveClass('end-4');
        expect(close).not.toHaveClass('right-4');
    });
});
