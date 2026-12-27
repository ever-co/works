import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PluginSettingsSchema } from '@/lib/api/plugins';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ refresh: vi.fn() }),
}));

import { UnreadableNumber } from '@/lib/utils/unreadable-number';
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
        budget: { type: 'number', title: 'Budget' },
        retries: { type: 'integer', title: 'Retries', minimum: 0, maximum: 10 },
        scale: { type: 'number', title: 'Scale', minimum: 0.5, maximum: 3 },
        sizes: {
            type: 'object',
            title: 'Sizes',
            properties: { postgres: { type: 'integer', minimum: 1 } },
        },
        ports: { type: 'array', title: 'Ports', items: { type: 'integer' } },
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
        const { result, onSave } = renderSettings({});

        act(() => result.current.handleFieldChange('authMode', 'oauth', false));
        await act(async () => {
            await result.current.handleSave();
        });

        expect(result.current.validationError).toBe(
            'Billing Mode must be one of: Claude subscription, Anthropic API key',
        );
        expect(onSave).not.toHaveBeenCalled();
    });

    it('keeps the stored values for a field whose choices have no labels', async () => {
        const { result } = renderSettings({});

        act(() => result.current.handleFieldChange('format', 'bmp', false));
        await act(async () => {
            await result.current.handleSave();
        });

        expect(result.current.validationError).toBe('Format must be one of: png, jpg');
    });
});

describe('usePluginSettings numbers', () => {
    const unclear = new UnreadableNumber('1.234');

    it.each([
        ['budget', unclear],
        ['retries', unclear],
        ['sizes', { postgres: unclear }],
        ['ports', [80, unclear]],
    ])('does not save %s while a number in it is unclear', async (key, value) => {
        const { result, onSave } = renderSettings({});

        act(() => result.current.handleFieldChange(key, value, false));
        await act(async () => {
            await result.current.handleSave();
        });

        expect(result.current.validationError).toBe('invalidNumbers');
        expect(onSave).not.toHaveBeenCalled();
    });

    it('saves a number the way the field handed it over', async () => {
        const { result, onSave } = renderSettings({});

        act(() => result.current.handleFieldChange('budget', 12.5, false));
        await act(async () => {
            await result.current.handleSave();
        });

        expect(onSave).toHaveBeenCalledWith({
            settings: { budget: 12.5 },
            secretSettings: undefined,
        });
    });

    it.each([
        ['scale', 15, 'Scale must be at most 3'],
        ['retries', 50, 'Retries must be at most 10'],
        ['retries', -1, 'Retries must be at least 0'],
    ])('does not save %s of %s', async (key, value, message) => {
        const { result, onSave } = renderSettings({});

        act(() => result.current.handleFieldChange(key, value, false));
        await act(async () => {
            await result.current.handleSave();
        });

        expect(result.current.validationError).toBe(message);
        expect(onSave).not.toHaveBeenCalled();
    });

    it.each([
        ['scale', 15],
        ['retries', 50],
        ['authMode', 'invoice'],
    ])('saves another setting next to a stored %s of %s', async (key, value) => {
        const { result, onSave } = renderSettings({ [key]: value });

        act(() => result.current.handleFieldChange('format', 'png', false));
        await act(async () => {
            await result.current.handleSave();
        });

        expect(result.current.validationError).toBeNull();
        expect(onSave).toHaveBeenCalledExactlyOnceWith({
            settings: { format: 'png' },
            secretSettings: undefined,
        });
    });

    it.each([
        [
            { retries: 50, scale: 15 },
            'saveError Retries must be at most 10. Scale must be at most 3',
        ],
        [{ retries: 5 }, 'saveError'],
    ])(
        'names what the schema refuses of %o when the API refuses the save',
        async (stored, message) => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const { result, onSave } = renderSettings(stored);
            onSave.mockRejectedValueOnce(new Error('refused'));

            act(() => result.current.handleFieldChange('format', 'png', false));
            await act(async () => {
                await result.current.handleSave();
            });

            expect(result.current.validationError).toBe(message);
        },
    );

    it('names a stored value outside its limits when it is changed to another one', async () => {
        const { result, onSave } = renderSettings({ retries: 50 });

        act(() => result.current.handleFieldChange('retries', 40, false));
        await act(async () => {
            await result.current.handleSave();
        });

        expect(result.current.validationError).toBe('Retries must be at most 10');
        expect(onSave).not.toHaveBeenCalled();
    });
});
