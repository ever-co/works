import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { DialogClose } from './dialog';

const RIGHT_TO_LEFT = new Set(['ar', 'he']);

function directionOf(locale: string): 'rtl' | 'ltr' {
    if (RIGHT_TO_LEFT.has(locale)) {
        return 'rtl';
    }
    return 'ltr';
}

function renderClose(locale: string) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <div dir={directionOf(locale)}>
                <DialogClose onClose={vi.fn()} />
            </div>
        </NextIntlClientProvider>,
    );
}

describe('DialogClose', () => {
    afterEach(cleanup);

    it.each(['ar', 'he'])(
        'sits at the end of the line so a right-to-left title starts clear of it (%s)',
        (locale) => {
            renderClose(locale);

            const close = screen.getByRole('button');
            expect(close).toHaveClass('end-4');
            expect(close).not.toHaveClass('right-4');
        },
    );

    it('keeps the same class in left-to-right pages, where the inline end is the right edge', () => {
        renderClose('en');

        const close = screen.getByRole('button');
        expect(close).toHaveClass('end-4', 'top-4');
        expect(close).not.toHaveClass('left-4');
    });
});
