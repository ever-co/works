import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { UserPlugin } from '@/lib/api/plugins';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('@/app/actions/plugins', () => ({
    enablePlugin: vi.fn(),
    disablePlugin: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

import { PluginsList } from './PluginsList';

afterEach(cleanup);

function plugin(pluginId: string, category: string, capabilities: string[]): UserPlugin {
    return {
        id: pluginId,
        pluginId,
        name: `Sample ${pluginId}`,
        version: '1.0.0',
        description: '',
        category,
        capabilities,
        installed: true,
        enabled: false,
        systemPlugin: false,
        builtIn: true,
    } as unknown as UserPlugin;
}

const PLUGINS = [
    plugin('models', 'ai-provider', ['ai-provider']),
    plugin('chat', 'connector', ['connector', 'connector-slack', 'event-source']),
    plugin('steps', 'pipeline', ['pipeline']),
];

function renderList(initialQuery = '', locale = 'de') {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <PluginsList
                plugins={PLUGINS}
                categories={['ai-provider', 'connector']}
                initialQuery={initialQuery}
            />
        </NextIntlClientProvider>,
    );
}

describe('PluginsList', () => {
    it('names the categories and capabilities in German', () => {
        renderList();

        expect(screen.getByRole('button', { name: 'KI-Anbieter' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Konnektoren' })).toBeInTheDocument();
        expect(screen.getByText('Ereignisquelle')).toBeInTheDocument();
        expect(screen.queryByText('AI Providers')).toBeNull();
        expect(screen.queryByText('Event Source')).toBeNull();
    });

    it('finds a plugin by the German name of what it does', () => {
        renderList();
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'konnektor slack' } });

        expect(screen.getByText('Sample chat')).toBeInTheDocument();
        expect(screen.queryByText('Sample models')).toBeNull();
    });

    it('finds a Turkish name that begins with a dotted capital I', () => {
        renderList('iş akışı', 'tr');

        expect(screen.getByText('Sample steps')).toBeInTheDocument();
        expect(screen.queryByText('Sample models')).toBeNull();
    });

    it('still finds a plugin by the English name', () => {
        renderList('AI Providers');

        expect(screen.getByText('Sample models')).toBeInTheDocument();
        expect(screen.queryByText('Sample chat')).toBeNull();
    });
});
