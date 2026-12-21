import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PluginSettingsSchemaProperty } from '@/lib/api/plugins';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { PluginSettingsField } from './PluginSettingsField';

const SCHEMA = {
    type: 'string',
    title: 'Network access',
    enum: ['public-only', 'allowlist'],
} as PluginSettingsSchemaProperty;

function renderField(onChange: (value: unknown) => void) {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            <PluginSettingsField
                name="networkPolicy"
                schema={SCHEMA}
                value="public-only"
                onChange={onChange}
            />
        </NextIntlClientProvider>,
    );
}

describe('PluginSettingsField choices', () => {
    afterEach(() => cleanup());

    it('shows each choice in a readable form and saves the raw value', () => {
        const onChange = vi.fn();
        renderField(onChange);

        const trigger = screen.getByRole('button', { expanded: false });
        expect(trigger).toHaveTextContent('Public only');
        expect(trigger).not.toHaveTextContent('public-only');

        fireEvent.click(trigger);
        expect(screen.getByRole('option', { name: 'Public only' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('option', { name: 'Allowlist' }));

        expect(onChange).toHaveBeenCalledWith('allowlist');
    });
});
