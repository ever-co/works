import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { PluginSettingsSchemaProperty } from '@/lib/api/plugins';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { PluginSettingsField } from './PluginSettingsField';

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

/** Plugin descriptions name the choices by their values, as this one does. */
const SCHEMA = {
    type: 'string',
    title: 'Sub-resource policy',
    description:
        '"public-only" lets a page load assets from any public host. "allowlist" restricts every asset to the navigation allowlist.',
    enum: ['public-only', 'allowlist'],
} as PluginSettingsSchemaProperty;

/** A schema that labels two of its three choices through oneOf titles. */
const LABELED_SCHEMA = {
    type: 'string',
    title: 'Storage mode',
    enum: ['separate-repo', 'data-repo', 'legacy'],
    oneOf: [
        { type: 'string', const: 'separate-repo', title: 'Separate repository' },
        { type: 'string', const: 'data-repo', title: 'Work data repository' },
    ],
} as PluginSettingsSchemaProperty;

function renderField(
    onChange: Mock,
    schema: PluginSettingsSchemaProperty = SCHEMA,
    value = 'public-only',
) {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            <PluginSettingsField
                name="networkPolicy"
                schema={schema}
                value={value}
                onChange={onChange}
            />
        </NextIntlClientProvider>,
    );
}

describe('PluginSettingsField choices', () => {
    afterEach(() => cleanup());

    it('shows each choice as its description names it and saves that value', () => {
        const onChange = vi.fn();
        renderField(onChange);

        const trigger = screen.getByRole('button', { expanded: false });
        expect(trigger).toHaveTextContent('public-only');

        fireEvent.click(trigger);
        expect(screen.getByRole('option', { name: 'public-only' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('option', { name: 'allowlist' }));

        expect(onChange).toHaveBeenCalledWith('allowlist');
    });

    it('shows the label the schema gives a choice and saves its value', () => {
        const onChange = vi.fn();
        renderField(onChange, LABELED_SCHEMA, 'separate-repo');

        const trigger = screen.getByRole('button', { expanded: false });
        expect(trigger).toHaveTextContent('Separate repository');
        expect(trigger).not.toHaveTextContent('separate-repo');

        fireEvent.click(trigger);
        fireEvent.click(screen.getByRole('option', { name: 'Work data repository' }));

        expect(onChange).toHaveBeenCalledWith('data-repo');
    });

    it('shows the value of a choice the schema gives no label', () => {
        const onChange = vi.fn();
        renderField(onChange, LABELED_SCHEMA, 'legacy');

        const trigger = screen.getByRole('button', { expanded: false });
        expect(trigger).toHaveTextContent('legacy');

        fireEvent.click(trigger);
        fireEvent.click(screen.getByRole('option', { name: 'Separate repository' }));

        expect(onChange).toHaveBeenCalledWith('separate-repo');
    });
});
