import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { Input } from './input';

afterEach(cleanup);

function renderNumber(locale: string) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <Input type="number" defaultValue="50.00" aria-label="cap" />
        </NextIntlClientProvider>,
    );
    return screen.getByRole('spinbutton');
}

describe('Input type number', () => {
    it('keeps room for the step buttons after the default padding is applied', () => {
        const input = renderNumber('en');

        expect(input).toHaveClass('pe-8');
        expect(input).not.toHaveClass('pr-8');
    });

    it('puts the step buttons at the inline end so a right-to-left value starts clear of them', () => {
        const input = renderNumber('ar');

        const stepButtons = input.nextElementSibling;
        expect(stepButtons).toHaveClass('end-0', 'border-s', 'rounded-e-lg');
        expect(stepButtons).not.toHaveClass('right-0');
    });
});
