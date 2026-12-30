import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { UserPlugin } from '@/lib/api/plugins';

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/plugins', () => ({
    updatePluginSettings: vi.fn(),
    enablePlugin: vi.fn(),
    disablePlugin: vi.fn(),
}));
vi.mock('@/components/settings/PluginOAuthConnection', () => ({
    PluginOAuthConnection: () => null,
}));
vi.mock('./PluginReadme', () => ({ PluginReadme: () => null }));

import { PluginSettingsInline } from '@/components/settings/PluginSettingsInline';
import { PluginSettings } from './PluginSettings';

const texts = localeMessages('de').dashboard.plugins;

function plugin(over: Record<string, unknown>): UserPlugin {
    return {
        id: 'research-plugin',
        pluginId: 'research-plugin',
        name: 'Research Plugin',
        category: 'search',
        capabilities: ['search'],
        state: 'loaded',
        installed: true,
        enabled: true,
        visibility: 'public',
        settings: {},
        ...over,
    } as unknown as UserPlugin;
}

function show(element: ReactElement) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            {element}
        </NextIntlClientProvider>,
    );
}

const FIELDS = {
    type: 'object',
    properties: { region: { type: 'string', title: 'Region', 'x-scope': 'user' } },
};

describe('a plugin that could not be loaded', () => {
    it('says so in the settings list', () => {
        show(<PluginSettingsInline plugin={plugin({ state: 'error' })} defaultExpanded />);

        expect(screen.getByText(texts.couldNotLoad)).toBeTruthy();
        expect(screen.queryByText(texts.noSettings)).toBeNull();
    });

    it('says so on its own page', () => {
        show(<PluginSettings plugin={plugin({ state: 'error' })} />);

        expect(screen.getByText(texts.couldNotLoad)).toBeTruthy();
    });

    it('still says that a loaded plugin has no settings', () => {
        show(<PluginSettingsInline plugin={plugin({})} defaultExpanded />);

        expect(screen.getByText(texts.noSettings)).toBeTruthy();
        expect(screen.queryByText(texts.couldNotLoad)).toBeNull();
    });

    it('still shows the fields of a plugin whose start failed', () => {
        const failedStart = plugin({ state: 'error', settingsSchema: FIELDS });

        show(<PluginSettingsInline plugin={failedStart} defaultExpanded />);

        expect(screen.getByText('Region')).toBeTruthy();
        expect(screen.queryByText(texts.couldNotLoad)).toBeNull();
    });
});
