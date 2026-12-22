import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PluginSettingsSchema } from '@/lib/api/plugins';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ refresh: vi.fn() }),
}));

import { usePluginSettings } from './use-plugin-settings';

const schema: PluginSettingsSchema = {
    type: 'object',
    properties: {
        authMode: {
            type: 'string',
            title: 'Billing Mode',
            enum: ['subscription', 'api-key'],
            oneOf: [
                { type: 'string', const: 'subscription', title: 'Claude subscription' },
                { type: 'string', const: 'api-key', title: 'Anthropic API key' },
            ],
        },
        format: { type: 'string', title: 'Format', enum: ['png', 'jpg'] },
    },
};

function renderSettings(initialSettings: Record<string, unknown>) {
    const onSave = vi.fn(async () => undefined);
    const rendered = renderHook(() =>
        usePluginSettings({
            schema,
            initialSettings,
            scopes: ['global', 'user'],
            onSave,
            scope: 'user',
        }),
    );
    return { ...rendered, onSave };
}

describe('usePluginSettings choice errors', () => {
    it('names the allowed choices by the labels the dropdown shows', async () => {
        const { result, onSave } = renderSettings({ authMode: 'oauth' });

        await act(async () => {
            await result.current.handleSave();
        });

        expect(result.current.validationError).toBe(
            'Billing Mode must be one of: Claude subscription, Anthropic API key',
        );
        expect(onSave).not.toHaveBeenCalled();
    });

    it('keeps the stored values for a field whose choices have no labels', async () => {
        const { result } = renderSettings({ format: 'bmp' });

        await act(async () => {
            await result.current.handleSave();
        });

        expect(result.current.validationError).toBe('Format must be one of: png, jpg');
    });
});
