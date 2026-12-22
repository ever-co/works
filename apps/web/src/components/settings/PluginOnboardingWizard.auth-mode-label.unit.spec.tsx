import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PluginSettingsSchemaProperty, UserPlugin } from '@/lib/api/plugins';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/lib/hooks/use-plugin-device-auth', () => ({
    usePluginDeviceAuth: () => ({
        status: null,
        error: null,
        isLoading: false,
        isStarting: false,
        refresh: vi.fn(),
        start: vi.fn(),
    }),
}));

import { PluginOnboardingWizard } from './PluginOnboardingWizard';

const plugin = {
    pluginId: 'billing-plugin',
    name: 'Billing Plugin',
    description: 'A plugin with a billing mode.',
    capabilities: ['pipeline'],
} as unknown as UserPlugin;

function renderWizard(authMode: PluginSettingsSchemaProperty) {
    const settings: Record<string, unknown> = { authMode: 'api-key' };
    render(
        <PluginOnboardingWizard
            plugin={plugin}
            initialSettings={settings}
            visibleProperties={{ authMode }}
            getFieldValue={(key) => settings[key]}
            handleFieldChange={vi.fn()}
            handleSave={vi.fn(() => Promise.resolve())}
            isSaving={false}
            saveSuccess={false}
            validationError={null}
            saveMessage={null}
        />,
    );
}

describe('PluginOnboardingWizard auth mode badge', () => {
    it('names the chosen mode by its label when the schema gives one', () => {
        renderWizard({
            type: 'string',
            title: 'Billing Mode',
            enum: ['subscription', 'api-key'],
            oneOf: [
                { type: 'string', const: 'subscription', title: 'Plan subscription' },
                { type: 'string', const: 'api-key', title: 'Provider API key' },
            ],
        });

        expect(screen.getAllByText('Provider API key').length).toBeGreaterThan(0);
        expect(screen.queryByText('api-key')).toBeNull();
    });

    it('keeps the raw value when the schema gives no label', () => {
        renderWizard({ type: 'string', title: 'Billing Mode', enum: ['subscription', 'api-key'] });

        expect(screen.getAllByText('api-key').length).toBeGreaterThan(0);
    });
});
