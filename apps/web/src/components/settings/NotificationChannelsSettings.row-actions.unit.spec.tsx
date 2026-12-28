import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { NotificationChannel } from '@/lib/api/notification-channels';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const actions = vi.hoisted(() => ({
    createNotificationChannel: vi.fn(),
    sendNotificationChannelTest: vi.fn(),
    deleteNotificationChannel: vi.fn(),
    updateNotificationChannel: vi.fn(),
    listNotificationChannelDeliveries: vi.fn(),
}));
vi.mock('@/app/actions/notification-channels', () => actions);
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { NotificationChannelsSettings } from './NotificationChannelsSettings';

const OLD_ADDRESS = 'https://hooks.example.com/services/old';
const NEW_ADDRESS = 'https://hooks.example.com/services/new';

const TEAM_CHANNEL: NotificationChannel = {
    id: 'channel-1',
    userId: 'user-1',
    pluginId: 'slack-channel',
    name: 'Team alerts',
    targetConfig: { webhookUrl: OLD_ADDRESS, username: 'Works' },
    verified: false,
    disabledAt: null,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    lastDelivery: null,
};

const BOT_CHANNEL: NotificationChannel = {
    ...TEAM_CHANNEL,
    id: 'channel-2',
    pluginId: 'telegram-channel',
    name: 'Omar',
    targetConfig: { botToken: 'sample-token', chatId: '@old' },
};

function renderPage(channels: NotificationChannel[]) {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <NotificationChannelsSettings initialChannels={channels} />
        </NextIntlClientProvider>,
    );
}

function press(name: string) {
    fireEvent.click(screen.getByRole('button', { name }));
}

function type(label: string, value: string) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('what can be done with a channel after it was added', () => {
    beforeEach(() => vi.resetAllMocks());
    afterEach(cleanup);

    it('changes the address and keeps the details that the form does not show', async () => {
        const saved = { ...TEAM_CHANNEL, name: 'Shop alerts' };
        actions.updateNotificationChannel.mockResolvedValue({ success: true, channel: saved });
        renderPage([TEAM_CHANNEL]);

        press('Edit');
        expect(await screen.findByLabelText('Incoming Webhook URL')).toHaveValue(OLD_ADDRESS);
        type('Name', 'Shop alerts');
        type('Incoming Webhook URL', NEW_ADDRESS);
        press('Save changes');

        expect(await screen.findByText('Shop alerts')).toBeVisible();
        expect(actions.updateNotificationChannel).toHaveBeenCalledWith('channel-1', {
            name: 'Shop alerts',
            targetConfig: { webhookUrl: NEW_ADDRESS, username: 'Works' },
        });
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('never shows a saved token, and keeps it when its field stays empty', async () => {
        actions.updateNotificationChannel.mockResolvedValue({
            success: true,
            channel: BOT_CHANNEL,
        });
        renderPage([BOT_CHANNEL]);

        press('Edit');
        expect(await screen.findByLabelText('Bot Token')).toHaveValue('');
        type('Chat ID', '@new');
        press('Save changes');

        await waitFor(() =>
            expect(actions.updateNotificationChannel).toHaveBeenCalledWith('channel-2', {
                targetConfig: { botToken: 'sample-token', chatId: '@new' },
            }),
        );
    });

    it('says what is wrong before anything is sent, and keeps what was typed', async () => {
        renderPage([TEAM_CHANNEL, { ...TEAM_CHANNEL, id: 'channel-3', name: 'Ops alerts' }]);

        fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
        await screen.findByRole('dialog');
        type('Name', 'Ops alerts');
        press('Save changes');
        expect(screen.getByRole('alert')).toHaveTextContent(
            'Another Slack channel already has this name.',
        );

        type('Name', 'Shop alerts');
        type('Incoming Webhook URL', '');
        press('Save changes');
        expect(screen.getByRole('alert')).toHaveTextContent('Incoming Webhook URL is required.');
        expect(screen.getByLabelText('Name')).toHaveValue('Shop alerts');
        expect(actions.updateNotificationChannel).not.toHaveBeenCalled();
    });

    it('does not add a channel under the name of a paused one', () => {
        renderPage([{ ...TEAM_CHANNEL, disabledAt: '2026-12-20T09:00:00.000Z' }]);

        press('Add channel');
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'slack-channel' } });
        type('Name', 'Team alerts');
        type('Incoming Webhook URL', NEW_ADDRESS);
        press('Create channel');

        expect(
            screen.getByText(
                'Another Slack channel already has this name. Choose a different one.',
            ),
        ).toBeVisible();
        expect(actions.createNotificationChannel).not.toHaveBeenCalled();
    });

    it('pauses a channel, and resumes one that was paused before', async () => {
        const paused = { ...TEAM_CHANNEL, disabledAt: '2026-12-20T09:00:00.000Z' };
        actions.updateNotificationChannel.mockResolvedValueOnce({ success: true, channel: paused });
        actions.updateNotificationChannel.mockResolvedValueOnce({
            success: true,
            channel: TEAM_CHANNEL,
        });
        renderPage([TEAM_CHANNEL]);

        press('Pause');
        expect(await screen.findByText('Paused')).toBeVisible();
        expect(screen.queryByRole('button', { name: 'Test' })).toBeNull();

        press('Resume');
        expect(await screen.findByRole('button', { name: 'Test' })).toBeVisible();
        expect(screen.queryByText('Paused')).toBeNull();
        expect(actions.updateNotificationChannel.mock.calls).toEqual([
            ['channel-1', { disabled: true }],
            ['channel-1', { disabled: false }],
        ]);
    });

    it('says that a channel could not be paused, also when no answer came', async () => {
        actions.updateNotificationChannel.mockRejectedValue(new Error('offline'));
        renderPage([TEAM_CHANNEL]);

        press('Pause');

        expect(
            await screen.findByText('✗ The channel could not be paused. Try again.'),
        ).toBeVisible();
        expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled();
    });

    it('marks a channel whose last message failed, and lists the failures first', async () => {
        const failed = {
            id: 'attempt-1',
            status: 'failed' as const,
            error: 'Webhook failed (404): no_service',
            createdAt: '2026-12-20T09:00:00.000Z',
        };
        const delivered = {
            id: 'attempt-2',
            status: 'delivered' as const,
            error: null,
            createdAt: '2026-12-21T09:00:00.000Z',
        };
        actions.listNotificationChannelDeliveries.mockResolvedValue({
            success: true,
            deliveries: [delivered, failed],
        });
        renderPage([{ ...TEAM_CHANNEL, lastDelivery: failed }]);
        expect(screen.getByText('Last message failed')).toBeVisible();

        press('Recent deliveries');

        const [first, second] = await screen.findAllByRole('listitem');
        expect(first).toHaveTextContent('Webhook failed (404): no_service');
        expect(within(second).getByText('Delivered')).toBeVisible();
        expect(screen.getByText('Failed attempts: 1 of 2')).toBeVisible();
        expect(actions.listNotificationChannelDeliveries).toHaveBeenCalledWith('channel-1');
    });

    it('does not call the last message failed after a test arrived, also once the name was changed', async () => {
        const failed = {
            id: 'attempt-1',
            status: 'failed' as const,
            error: 'Webhook failed (404): no_service',
            createdAt: '2026-12-20T09:00:00.000Z',
        };
        actions.sendNotificationChannelTest.mockResolvedValue({
            success: true,
            status: 'delivered',
        });
        actions.updateNotificationChannel.mockResolvedValue({
            success: true,
            channel: { id: TEAM_CHANNEL.id, name: 'Shop alerts' },
        });
        renderPage([{ ...TEAM_CHANNEL, lastDelivery: failed }]);

        press('Test');
        expect(await screen.findByRole('button', { name: 'Test' })).toBeEnabled();
        press('Edit');
        await screen.findByRole('dialog');
        type('Name', 'Shop alerts');
        press('Save changes');

        expect(await screen.findByText('Shop alerts')).toBeVisible();
        expect(screen.queryByText('Last message failed')).toBeNull();
    });

    it('offers another try when the deliveries could not be loaded', async () => {
        actions.listNotificationChannelDeliveries.mockResolvedValueOnce({ success: false });
        actions.listNotificationChannelDeliveries.mockResolvedValueOnce({
            success: true,
            deliveries: [],
        });
        renderPage([TEAM_CHANNEL]);

        press('Recent deliveries');
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'The deliveries could not be loaded.',
        );
        press('Try again');

        expect(
            await screen.findByText('No messages have been sent to this channel yet.'),
        ).toBeVisible();
    });
});
