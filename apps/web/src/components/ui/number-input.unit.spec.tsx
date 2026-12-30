import { useState, type FormEvent } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { NumberInput } from './number-input';

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

afterEach(cleanup);

function Field({ staysInside, step }: { staysInside?: boolean; step?: number }) {
    const [value, setValue] = useState<FieldNumber>(60);
    return (
        <>
            <NumberInput
                label="Minutes"
                value={value}
                min={15}
                max={1440}
                isWhole
                step={step}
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

    it('hands over the number inside the limits before Enter sends the form', async () => {
        const send = vi.fn();
        const sendShownNumber = (event: FormEvent) => {
            event.preventDefault();
            send(screen.getByRole('status').textContent);
        };
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <form onSubmit={sendShownNumber}>
                    <Field staysInside />
                </form>
            </NextIntlClientProvider>,
        );

        await userEvent.type(screen.getByLabelText('Minutes'), '00{Enter}');

        expect(send.mock.calls).toEqual([['1440']]);
        expect(screen.getByLabelText('Minutes')).toHaveDisplayValue('1440');
    });

    it('does not touch the text while Enter accepts the characters of a keyboard', () => {
        render(
            <NextIntlClientProvider locale="ja" messages={localeMessages('ja')} timeZone="UTC">
                <Field staysInside />
            </NextIntlClientProvider>,
        );
        const field = screen.getByLabelText('Minutes');
        fireEvent.change(field, { target: { value: '５０' } });

        fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
        expect(field).toHaveDisplayValue('５０');

        fireEvent.keyDown(field, { key: 'Enter' });
        expect(field).toHaveDisplayValue('50');
    });

    it('steps by as much as the page says and stays inside the limits', () => {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <Field step={700} />
            </NextIntlClientProvider>,
        );
        const field = screen.getByLabelText('Minutes');

        fireEvent.keyDown(field, { key: 'ArrowUp' });
        expect(screen.getByRole('status')).toHaveTextContent('760');

        fireEvent.keyDown(field, { key: 'ArrowUp' });
        expect(screen.getByRole('status')).toHaveTextContent('1440');
    });

    it('leaves a number outside the limits where the page does not ask for the nearest one', () => {
        expect(typeAndLeave('de', '5')).toHaveDisplayValue('5');
        expect(screen.getByRole('status')).toHaveTextContent('5');
    });
});
