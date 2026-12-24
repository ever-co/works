import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { NumberInput } from './number-input';

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

afterEach(cleanup);

function Field({ staysInside }: { staysInside?: boolean }) {
    const [value, setValue] = useState<FieldNumber>(60);
    return (
        <>
            <NumberInput
                label="Minutes"
                value={value}
                min={15}
                max={1440}
                isWhole
                staysInside={staysInside}
                onChange={setValue}
            />
            <output>{String(value)}</output>
        </>
    );
}

function typeAndLeave(locale: string, text: string, staysInside?: boolean) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <Field staysInside={staysInside} />
        </NextIntlClientProvider>,
    );
    const field = screen.getByLabelText('Minutes');
    fireEvent.change(field, { target: { value: text } });
    fireEvent.blur(field);
    return field;
}

describe('NumberInput, when the person leaves the field', () => {
    it.each([
        ['5', '15'],
        ['-3', '15'],
        ['2.000', '1440'],
        ['1.200', '1200'],
        ['90', '90'],
    ])('shows and hands over a number inside the limits for %s', (typed, inside) => {
        const field = typeAndLeave('de', typed, true);
        expect(field).toHaveDisplayValue(inside);
        expect(screen.getByRole('status')).toHaveTextContent(inside);
    });

    it.each(['', '1,5', 'soon'])('leaves "%s" as it is', (typed) => {
        expect(typeAndLeave('de', typed, true)).toHaveDisplayValue(typed);
    });

    it('leaves a number outside the limits where the page does not ask for the nearest one', () => {
        expect(typeAndLeave('de', '5')).toHaveDisplayValue('5');
        expect(screen.getByRole('status')).toHaveTextContent('5');
    });
});
