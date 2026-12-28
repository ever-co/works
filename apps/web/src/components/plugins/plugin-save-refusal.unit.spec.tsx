import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { UserPlugin, WorkPlugin } from '@/lib/api/plugins';

const { refusal } = vi.hoisted(() => ({ refusal: vi.fn() }));

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/plugins', () => ({
    updatePluginSettings: refusal,
    updateWorkPluginSettings: refusal,
    enablePlugin: vi.fn(),
    disablePlugin: vi.fn(),
}));
vi.mock('./PluginReadme', () => ({ PluginReadme: () => null }));

import { OnboardingPluginStep } from '@/components/onboarding/OnboardingPluginStep';
import { PluginSettingsInline } from '@/components/settings/PluginSettingsInline';
import { WorkPluginSettingsModal } from '@/components/works/detail/plugins/WorkPluginSettingsModal';
import { PluginSettings } from './PluginSettings';

const texts = localeMessages('de').dashboard.plugins;
const { noAnswer } = localeMessages('de').api.errors;

const PLUGIN = {
    id: 'research-plugin',
    pluginId: 'research-plugin',
    name: 'Research Plugin',
    version: '1.0.0',
    category: 'search',
    capabilities: ['search'],
    state: 'loaded',
    installed: true,
    enabled: true,
    visibility: 'public',
    settings: {},
    settingsSchema: {
        type: 'object',
        properties: { region: { type: 'string', title: 'Region' } },
    },
};
const userPlugin = PLUGIN as unknown as UserPlugin;
const workPlugin = PLUGIN as unknown as WorkPlugin;

const FORMS = [
    {
        place: 'the settings list',
        form: <PluginSettingsInline plugin={userPlugin} defaultExpanded />,
    },
    { place: 'the page of the plugin', form: <PluginSettings plugin={userPlugin} /> },
    { place: 'the first setup', form: <OnboardingPluginStep plugin={userPlugin} /> },
    {
        place: 'a Work',
        form: (
            <WorkPluginSettingsModal
                open
                onOpenChange={vi.fn()}
                workId="work-1"
                plugin={workPlugin}
            />
        ),
    },
];

async function save(form: ReactElement) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            {form}
        </NextIntlClientProvider>,
    );
    await userEvent.type(await screen.findByRole('textbox'), 'eu');
    await userEvent.click(screen.getByRole('button', { name: /speichern/i }));
}

describe('plugin settings the server did not save', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    it.each(FORMS)('says in $place that the plugin could not be loaded', async ({ form }) => {
        refusal.mockResolvedValue({
            success: false,
            error: 'Research Plugin could not be loaded on this server',
            code: 'PLUGIN_LOAD_FAILED',
        });

        await save(form);

        // The first setup shows its message above the button and next to it.
        const [message] = await screen.findAllByText(texts.notSavedCouldNotLoad);
        expect(message).toBeInTheDocument();
        expect(screen.queryByText(texts.saveError)).not.toBeInTheDocument();
    });

    it.each(FORMS)('keeps in $place what was typed when no answer came', async ({ form }) => {
        refusal.mockRejectedValue(new TypeError('Failed to fetch'));

        await save(form);

        const [message] = await screen.findAllByText(noAnswer);
        expect(message).toBeInTheDocument();
        expect(screen.getByRole('textbox')).toHaveValue('eu');
        expect(screen.queryByText(texts.saveError)).not.toBeInTheDocument();
    });

    it('keeps the general text for every other failure', async () => {
        refusal.mockResolvedValue({ success: false, error: 'connect ECONNREFUSED 10.0.0.1' });

        await save(<PluginSettingsInline plugin={userPlugin} defaultExpanded />);

        expect(await screen.findByText(texts.saveError)).toBeInTheDocument();
        expect(screen.queryByText(texts.notSavedCouldNotLoad)).not.toBeInTheDocument();
    });
});
