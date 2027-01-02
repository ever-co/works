import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { FormFieldDefinition } from '@/lib/api/types-only';

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { GeneratorNumberField } from './GeneratorNumberField';

const BUDGET = numberField('Budget', { validation: { min: 1, max: 500, decimals: true } });
const SHARE = numberField('Share', { defaultValue: 0.6, validation: { min: 0, max: 1 } });
const ITEMS = numberField('Items', { defaultValue: 50, validation: { min: 1, max: 5000 } });

function numberField(label: string, rest: Partial<FormFieldDefinition>): FormFieldDefinition {
    return { name: label.toLowerCase(), type: 'number', label, ...rest };
}

function openField(locale: string, field: FormFieldDefinition, stored?: unknown) {
    const onChange = vi.fn();
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    function Form() {
        const [value, setValue] = useState<unknown>(stored);
        const change = (next: unknown) => {
            onChange(next);
            setValue(next);
        };
        return (
            <form onSubmit={onSubmit}>
                <GeneratorNumberField field={field} value={value} onChange={change} />
                <button type="submit">Send</button>
            </form>
        );
    }
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <Form />
        </NextIntlClientProvider>,
    );
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: field.label });
    const type = async (text: string) => {
        await userEvent.clear(input);
        await userEvent.type(input, text);
    };
    const send = () => userEvent.click(screen.getByText('Send'));
    return { input, type, send, onChange, onSubmit };
}

describe('GeneratorNumberField', () => {
    it.each([
        ['de', BUDGET, '1,05', 1.05],
        ['de', BUDGET, '1.05', 1.05],
        ['en', BUDGET, '1.05', 1.05],
        ['en', BUDGET, '2,50', 2.5],
        ['de', SHARE, '0,05', 0.05],
        ['en', SHARE, '0.05', 0.05],
        ['de', ITEMS, '1.000', 1000],
        ['en', ITEMS, '1,000', 1000],
        ['en', ITEMS, '1000', 1000],
    ])('on a %s page takes %o typed as %s key by key', async (locale, field, typed, number) => {
        const { type, send, onChange, onSubmit } = openField(locale, field);

        await type(typed);
        await send();

        expect(onChange).toHaveBeenLastCalledWith(number);
        expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['de', BUDGET, '501', 'Budget: Geben Sie einen Wert von 1 bis 500 ein'],
        ['en', BUDGET, '0.5', 'Budget: enter a value from 1 to 500'],
        ['de', SHARE, '5', 'Share: Geben Sie einen Wert von 0 bis 1 ein'],
        ['en', ITEMS, '1.5', 'Enter a valid number: Items'],
    ])('on a %s page holds the form back over %o with %s', async (locale, field, typed, reason) => {
        const { input, type, send, onSubmit } = openField(locale, field);

        await type(typed);
        await send();

        expect(input.validationMessage).toBe(reason);
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it('lets the form go again once the number is right', async () => {
        const { input, type, send, onSubmit } = openField('en', BUDGET, 900);
        await send();
        expect(onSubmit).not.toHaveBeenCalled();

        await type('90');
        await send();

        expect(input.validationMessage).toBe('');
        expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    it('asks which number 1.234 is and holds the form back until then', async () => {
        const large = numberField('Budget', { validation: { min: 1, max: 5000, decimals: true } });
        const { type, send, onChange, onSubmit } = openField('de', large);
        await type('1.234');
        await send();
        expect(onSubmit).not.toHaveBeenCalled();

        await userEvent.click(within(screen.getByTestId('number-choice')).getByText('1,234'));
        await send();

        expect(onChange).toHaveBeenLastCalledWith(1.234);
        expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    it('shows the preset, and stays empty when it is emptied', async () => {
        const { input, onChange } = openField('de', SHARE);
        expect(input).toHaveDisplayValue('0,6');

        await userEvent.clear(input);

        expect(input).toHaveDisplayValue('');
        expect(onChange).toHaveBeenLastCalledWith(null);
    });

    it('steps by one between the limits', async () => {
        const { input, onChange } = openField('en', ITEMS, 4999);

        await userEvent.type(input, '{ArrowUp}{ArrowUp}');

        expect(onChange).toHaveBeenLastCalledWith(5000);
        expect(input).toHaveDisplayValue('5000');
    });
});
