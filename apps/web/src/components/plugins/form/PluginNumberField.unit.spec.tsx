import { useState } from 'react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PluginSettingsSchemaProperty } from '@/lib/api/plugins';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { PluginSettingsField } from './PluginSettingsField';

const BUDGET = { type: 'number', title: 'Budget' };
const SCALE = { type: 'number', title: 'Scale', default: 1, minimum: 0.5, maximum: 3 };
const TIMEOUT = { type: 'number', title: 'Timeout', minimum: 1000, maximum: 120_000 };
const TOKENS = { type: 'number', title: 'Max tokens', default: 4096 };
const TEMPERATURE = { type: 'number', title: 'Temperature', default: 0.7, minimum: 0, maximum: 2 };
const SIMILARITY = { type: 'number', title: 'Similarity', minimum: 0, maximum: 1 };
const BYTES = { type: 'number', title: 'Bytes', minimum: 1024, maximum: 209_715_200 };
const RETRIES = { type: 'integer', title: 'Retries', default: 3, minimum: 0, maximum: 5000 };

function openField(locale: string, schema: object, stored?: unknown) {
    const onChange = vi.fn();
    let store: (value: unknown) => void = () => undefined;
    function Form() {
        const [value, setValue] = useState<unknown>(stored);
        store = setValue;
        const change = (next: unknown) => {
            onChange(next);
            setValue(next);
        };
        return (
            <PluginSettingsField
                name="setting"
                schema={schema as PluginSettingsSchemaProperty}
                value={value}
                onChange={change}
            />
        );
    }
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <Form />
        </NextIntlClientProvider>,
    );
    const field = screen.getByRole('textbox');
    const type = async (text: string) => {
        await userEvent.clear(field);
        await userEvent.type(field, text);
    };
    return { onChange, field, type, store: (value: unknown) => store(value) };
}

describe('PluginNumberField', () => {
    afterEach(cleanup);

    it.each([
        ['de', BUDGET, '2,50', 2.5],
        ['de', BUDGET, '2.50', 2.5],
        ['en', BUDGET, '2,50', 2.5],
        ['de', BUDGET, '1.234,50', 1234.5],
        ['de', BUDGET, '250', 250],
        ['de', SCALE, '1,5', 1.5],
        ['de', TIMEOUT, '1.500', 1500],
        ['de', TEMPERATURE, '0,7', 0.7],
        ['de', SIMILARITY, '0,125', 0.125],
        ['en', SIMILARITY, '0.125', 0.125],
        ['de', BYTES, '209.715.200', 209_715_200],
        ['de', BYTES, '4.096', 4096],
        ['en', TOKENS, '4,096', 4096],
    ])('on a %s page hands over what %o shows for %s', async (locale, schema, typed, number) => {
        const { onChange, field, type } = openField(locale, schema);

        await type(typed);
        await userEvent.tab();

        expect(field).toHaveDisplayValue(typed);
        expect(onChange).toHaveBeenLastCalledWith(number);
        expect(screen.queryByTestId('number-choice')).toBeNull();
    });

    it.each([
        ['de', '1.000', 1000],
        ['en', '1.000', 1000],
        ['de', '1.234', 1234],
        ['en', '1,234', 1234],
        ['en', '7', 7],
    ])('on a %s page shows the whole number that %s means', async (locale, typed, number) => {
        const { onChange, field, type } = openField(locale, RETRIES);

        await type(typed);
        expect(onChange).toHaveBeenLastCalledWith(number);
        await userEvent.tab();

        expect(field).toHaveDisplayValue(String(number));
        expect(onChange).toHaveBeenLastCalledWith(number);
        expect(screen.queryByTestId('number-choice')).toBeNull();
    });

    it('hands over a number outside the limits, which the form refuses by name', async () => {
        const { onChange, field, type } = openField('de', SCALE);

        await type('15');

        expect(field).toHaveDisplayValue('15');
        expect(onChange).toHaveBeenLastCalledWith(15);
    });

    it('asks which number 1.234 is and hands over no number until then', async () => {
        const { onChange, field, type } = openField('de', TOKENS);

        await type('1.234');
        await userEvent.tab();
        expect(onChange).toHaveBeenLastCalledWith(new UnreadableNumber('1.234'));

        const question = within(screen.getByTestId('number-choice'));
        await userEvent.click(question.getByText('1234'));
        expect(onChange).toHaveBeenLastCalledWith(1234);
        expect(field).toHaveDisplayValue('1234');
        expect(screen.queryByTestId('number-choice')).toBeNull();
    });

    it('asks about 1.000 where only the 1 is inside the limits', async () => {
        const { onChange, type } = openField('de', SCALE);

        await type('1.000');
        await userEvent.tab();

        expect(onChange).toHaveBeenLastCalledWith(new UnreadableNumber('1.000'));
        expect(screen.getByTestId('number-choice')).toBeInTheDocument();
    });

    it.each([
        [BUDGET, '$'],
        [BUDGET, '-'],
        [BUDGET, ','],
        [BUDGET, 'abc'],
        [RETRIES, '12,5'],
    ])('hands over no number for %o with %s', async (schema, typed) => {
        const { onChange, type } = openField('de', schema);

        await type(typed);

        expect(onChange).toHaveBeenLastCalledWith(new UnreadableNumber(typed));
    });

    it('hands over null for an emptied field and stays empty', async () => {
        const { onChange, field } = openField('en', SCALE);
        expect(field).toHaveDisplayValue('1');

        await userEvent.clear(field);

        expect(onChange).toHaveBeenLastCalledWith(null);
        expect(field).toHaveDisplayValue('');
    });

    it('shows stored numbers and defaults with the decimal sign of the page', () => {
        const { field } = openField('de', { ...SCALE, default: 1.5 });
        expect(field).toHaveDisplayValue('1,5');
        expect(field).toHaveAttribute('placeholder', '1,5');
        cleanup();

        expect(openField('de', BUDGET, '0.7').field).toHaveDisplayValue('0,7');
        cleanup();
        expect(openField('de', TIMEOUT, 30_000).field).toHaveDisplayValue('30000');
    });

    it.each([
        ['a number', TOKENS, '4096'],
        ['a whole number', RETRIES, '3'],
    ])('hands over nothing for %s that is only looked at', async (_, schema, shown) => {
        const { onChange, field } = openField('de', schema);

        await userEvent.click(field);
        await userEvent.tab();

        expect(field).toHaveDisplayValue(shown);
        expect(onChange).not.toHaveBeenCalled();
    });

    it.each([
        ['group', { type: 'object', properties: { size: RETRIES } }, { size: 5 }, 'size'],
        ['list', { type: 'array', items: RETRIES }, [5], '0'],
    ])('hands over numbers and unclear ones in a %s', async (_, schema, stored, key) => {
        const { onChange, field, type } = openField('de', schema, stored);
        const handedOver = () => onChange.mock.lastCall?.[0][key];
        expect(field).toHaveDisplayValue('5');

        await type('1.234');
        expect(handedOver()).toBe(1234);

        await type('12,5');
        expect(handedOver()).toEqual(new UnreadableNumber('12,5'));
        expect(field).toHaveDisplayValue('12,5');
    });

    it('shows an unfinished number again when the field comes back', async () => {
        const { field } = openField('de', BUDGET, new UnreadableNumber('1.234'));
        expect(field).toHaveDisplayValue('1.234');

        await userEvent.click(field);
        await userEvent.tab();

        expect(screen.getByTestId('number-choice')).toBeInTheDocument();
    });

    it('moves an unfinished number along when the entry above it is removed', () => {
        const list = { type: 'array', items: RETRIES };
        const { store } = openField('de', list, [5]);

        act(() => store([new UnreadableNumber('12,5')]));

        expect(screen.getByRole('textbox')).toHaveDisplayValue('12,5');
    });

    // The step buttons stand on the left there, and the field itself reads from left to right.
    it('keeps the number clear of the step buttons on a page read from right to left', () => {
        const { field } = openField('ar', BUDGET, 250);

        expect(field).toHaveClass('rtl:pr-4', 'rtl:pl-8', 'rtl:text-right');
    });

    it('steps by one between the limits of the plugin', async () => {
        const { onChange, field } = openField('de', SCALE);

        await userEvent.type(field, '{ArrowUp}');
        expect(onChange).toHaveBeenLastCalledWith(2);
        await userEvent.type(field, '{ArrowUp}{ArrowUp}');
        expect(onChange).toHaveBeenLastCalledWith(3);
        await userEvent.type(field, '{ArrowDown}{ArrowDown}{ArrowDown}');
        expect(field).toHaveDisplayValue('0,5');
    });

    it('shows a value that is stored anew from outside', async () => {
        const { field, type, store } = openField('de', BUDGET, 5);

        await type('12,');
        expect(field).toHaveDisplayValue('12,');
        await vi.waitFor(() => {
            store(7.5);
            expect(field).toHaveDisplayValue('7,5');
        });
    });
});
