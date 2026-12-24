import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { UserPlugin } from '@/lib/api/plugins';

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/plugins', () => ({ updatePluginSettings: vi.fn() }));
vi.mock('@/components/settings/PluginOAuthConnection', () => ({
    PluginOAuthConnection: () => null,
}));
vi.mock('@/components/plugins/PluginReadme', () => ({ PluginReadme: () => null }));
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

import { OnboardingPluginStep } from './OnboardingPluginStep';

const PLUGIN = {
    pluginId: 'research-plugin',
    name: 'Research Plugin',
    capabilities: ['pipeline'],
    uiHints: { onboardingWizard: true },
    settingsSchema: {
        type: 'object',
        properties: { maxTurns: { type: 'integer', title: 'Max turns', minimum: 1 } },
    },
} as unknown as UserPlugin;

const WIZARD = localeMessages('de').onboarding.plugins.wizard;

describe('OnboardingPluginStep', () => {
    it('says that a plugin could not be loaded', () => {
        const failed = { ...PLUGIN, state: 'error', settingsSchema: {} } as unknown as UserPlugin;

        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <OnboardingPluginStep plugin={failed} />
            </NextIntlClientProvider>,
        );

        const texts = localeMessages('de');
        expect(screen.getByText(texts.dashboard.plugins.couldNotLoad)).toBeTruthy();
        expect(screen.queryByText(texts.onboarding.pluginStep.noSettings)).toBeNull();
    });

    it('still shows an unreadable number after another step', async () => {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <OnboardingPluginStep plugin={PLUGIN} />
            </NextIntlClientProvider>,
        );
        await userEvent.type(screen.getByRole('textbox'), '1,5');

        await userEvent.click(screen.getByRole('button', { name: WIZARD.continue }));
        expect(screen.queryByRole('textbox')).toBeNull();
        await userEvent.click(
            screen.getByRole('button', { name: new RegExp(WIZARD.steps.configure.title) }),
        );

        expect(screen.getByRole('textbox')).toHaveDisplayValue('1,5');
    });
});
