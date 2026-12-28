import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: { names?: string }) =>
        [key, values?.names].filter(Boolean).join(' '),
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, ...rest }: React.ComponentProps<'a'>) => <a {...rest}>{children}</a>,
}));

const actions = vi.hoisted(() => ({
    createNotificationChannel: vi.fn(),
    deleteNotificationChannel: vi.fn(),
    listNotificationChannelNames: vi.fn(),
    sendNotificationChannelTest: vi.fn(),
}));
vi.mock('@/app/actions/notification-channels', () => actions);

import type { UserPlugin } from '@/lib/api/plugins';
import { DiscordChannelCard } from './DiscordChannelCard';
import { discordPluginOf, isDiscordWebhookUrl } from './discord-webhook';

const WEBHOOK_URL = 'https://discord.com/api/webhooks/123/example';
const plugin = { pluginId: 'discord-channel', state: 'loaded' } as unknown as UserPlugin;

async function openCard() {
    render(<DiscordChannelCard plugin={plugin} />);
    await userEvent.click(screen.getByTestId('onboarding-communication-connect-discord'));
}

async function connectWith(webhookUrl: string) {
    await openCard();
    const field = await screen.findByTestId('onboarding-communication-discord-webhook');
    await userEvent.type(field, webhookUrl);
    await userEvent.click(screen.getByTestId('onboarding-communication-discord-connect'));
}

describe('DiscordChannelCard', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        actions.listNotificationChannelNames.mockResolvedValue([]);
        actions.createNotificationChannel.mockResolvedValue({
            success: true,
            channel: { id: 'channel-1', name: 'Discord' },
        });
        actions.sendNotificationChannelTest.mockResolvedValue({ success: true });
        actions.deleteNotificationChannel.mockResolvedValue({ success: true });
    });

    it('saves the channel, sends a test message and says what comes next', async () => {
        await connectWith(` ${WEBHOOK_URL} `);

        const connected = await screen.findByTestId('onboarding-communication-discord-connected');
        expect(connected).toHaveTextContent('nextStep');
        expect(screen.getByRole('link', { name: 'chooseNotifications' })).toHaveAttribute(
            'href',
            '/settings/notifications',
        );
        expect(actions.createNotificationChannel).toHaveBeenCalledWith({
            pluginId: 'discord-channel',
            name: 'Discord',
            targetConfig: { webhookUrl: WEBHOOK_URL },
        });
        expect(actions.sendNotificationChannelTest).toHaveBeenCalledWith('channel-1');
        expect(actions.deleteNotificationChannel).not.toHaveBeenCalled();
    });

    it('keeps the address and leaves no dead channel when Discord refuses the message', async () => {
        actions.sendNotificationChannelTest.mockResolvedValue({ success: false, error: '404' });
        await connectWith(WEBHOOK_URL);

        expect(await screen.findByText('testFailed')).toBeInTheDocument();
        expect(actions.deleteNotificationChannel).toHaveBeenCalledWith('channel-1');
        expect(screen.getByTestId('onboarding-communication-discord-webhook')).toHaveValue(
            WEBHOOK_URL,
        );
    });

    it.each([
        ['is refused', () => Promise.resolve({ success: false })],
        ['gets no answer', () => Promise.reject(new Error('offline'))],
    ])('says that the channel is still there when its removal %s', async (_case, removal) => {
        actions.sendNotificationChannelTest.mockResolvedValue({ success: false, error: '404' });
        actions.deleteNotificationChannel.mockImplementation(removal);
        await connectWith(WEBHOOK_URL);

        expect(await screen.findByText('notRemoved')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'allChannels' })).toHaveAttribute(
            'href',
            '/settings/integrations/channels',
        );
    });

    it('saves nothing for an address that is not a Discord webhook', async () => {
        await connectWith('https://example.com/api/webhooks/123/example');

        expect(await screen.findByText('invalidUrl')).toBeInTheDocument();
        expect(actions.createNotificationChannel).not.toHaveBeenCalled();
    });

    it('shows the channel that is connected already instead of asking again', async () => {
        actions.listNotificationChannelNames.mockResolvedValue(['Team news']);
        await openCard();

        expect(await screen.findByText('alreadyConnected Team news')).toBeInTheDocument();
        expect(screen.queryByTestId('onboarding-communication-discord-webhook')).toBeNull();
    });

    it('keeps the typed address when the card is closed and opened again', async () => {
        await openCard();
        const field = await screen.findByTestId('onboarding-communication-discord-webhook');
        await userEvent.type(field, WEBHOOK_URL);
        const toggle = screen.getByTestId('onboarding-communication-connect-discord');
        await userEvent.click(toggle);
        await userEvent.click(toggle);

        expect(await screen.findByTestId('onboarding-communication-discord-webhook')).toHaveValue(
            WEBHOOK_URL,
        );
    });

    it('does not call a plugin missing that only failed to load', () => {
        const broken = { ...plugin, state: 'error' } as UserPlugin;
        render(<DiscordChannelCard plugin={broken} />);

        expect(screen.getByRole('status')).toHaveTextContent('couldNotLoad');
        expect(screen.queryByTestId('onboarding-communication-discord-missing')).toBeNull();
        expect(screen.queryByTestId('onboarding-communication-connect-discord')).toBeNull();
    });

    it('does not call the plugin missing when the list of plugins could not be read', () => {
        render(<DiscordChannelCard plugin={discordPluginOf({})} />);

        expect(screen.getByRole('status')).toHaveTextContent('notChecked');
        expect(screen.queryByTestId('onboarding-communication-discord-missing')).toBeNull();
        expect(screen.queryByTestId('onboarding-communication-connect-discord')).toBeNull();
    });

    it('offers no button when the installation ships without the plugin', () => {
        render(<DiscordChannelCard plugin={discordPluginOf({ 'other-plugin': plugin })} />);

        expect(screen.queryByTestId('onboarding-communication-connect-discord')).toBeNull();
        expect(screen.getByTestId('onboarding-communication-discord-missing')).toHaveTextContent(
            'notInstalled',
        );
        expect(screen.getByRole('link', { name: 'allPlugins' })).toHaveAttribute(
            'href',
            '/plugins',
        );
    });
});

describe('isDiscordWebhookUrl', () => {
    it.each([
        ['https://discord.com/api/webhooks/1/a', true],
        ['https://canary.discord.com/api/v10/webhooks/1/a', true],
        ['https://discordapp.com/api/webhooks/1/a', true],
        ['http://discord.com/api/webhooks/1/a', false],
        ['https://discord.com/channels/1/2', false],
        ['https://discord.com.example.com/api/webhooks/1/a', false],
        ['discord.com/api/webhooks/1/a', false],
    ])('%s -> %s', (value, expected) => {
        expect(isDiscordWebhookUrl(value)).toBe(expected);
    });
});
