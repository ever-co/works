import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
vi.mock('../PluginReadme', () => ({ PluginReadme: () => null }));
vi.mock('./ComposioConnectionsPanel', () => ({
    ComposioConnectionsPanel: () => <p>connections</p>,
}));
vi.mock('./ComposioTriggersPanel', () => ({
    COMPOSIO_CONNECTIONS_ID: 'composio-connections',
    ComposioTriggersPanel: ({ hasWebhookSecret }: { hasWebhookSecret?: boolean }) => {
        if (hasWebhookSecret) return <p>triggers</p>;
        return <p>triggers without a secret</p>;
    },
}));

import { PluginSettings } from '../PluginSettings';

interface Saved {
    settings?: Record<string, unknown>;
    resolvedSettings?: Record<string, unknown>;
}

function show(saved: Saved) {
    const plugin = {
        id: 'composio',
        pluginId: 'composio',
        name: 'Composio Integrations',
        category: 'pipeline',
        capabilities: ['pipeline'],
        state: 'loaded',
        installed: true,
        enabled: true,
        visibility: 'public',
        settings: {},
        ...saved,
    } as unknown as UserPlugin;
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            <PluginSettings plugin={plugin} />
        </NextIntlClientProvider>,
    );
}

const MASKED = '••••••••';

afterEach(cleanup);

describe('the Composio panels on the page of the plugin', () => {
    // The API leaves the secrets of the person out of `resolvedSettings`.
    it.each<[string, Saved]>([
        ['the person saved both', { settings: { apiKey: MASKED, webhookSecret: MASKED } }],
        [
            'the person saved both and a default toolkit',
            {
                settings: { apiKey: MASKED, webhookSecret: MASKED, defaultToolkit: 'GMAIL' },
                resolvedSettings: { defaultToolkit: 'GMAIL' },
            },
        ],
        [
            'the key comes from the installation',
            { settings: { webhookSecret: MASKED }, resolvedSettings: { apiKey: MASKED } },
        ],
        [
            'the webhook secret comes from the installation',
            { settings: { apiKey: MASKED }, resolvedSettings: { webhookSecret: MASKED } },
        ],
    ])('know the key and the webhook secret when %s', (_case, saved) => {
        show(saved);

        expect(screen.getByText('connections')).toBeInTheDocument();
        expect(screen.getByText('triggers')).toBeInTheDocument();
    });

    it('say that the webhook secret is missing only when nobody saved one', () => {
        show({ settings: { apiKey: MASKED } });

        expect(screen.getByText('triggers without a secret')).toBeInTheDocument();
    });

    it('wait for the API key', () => {
        show({ settings: { webhookSecret: MASKED } });

        expect(screen.queryByText('connections')).toBeNull();
    });
});
