import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { NotificationChannel } from '@/lib/api/notification-channels';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const actions = vi.hoisted(() => ({
    createNotificationChannel: vi.fn(),
    sendNotificationChannelTest: vi.fn(),
    deleteNotificationChannel: vi.fn(),
    editNotificationChannel: vi.fn(),
    pauseNotificationChannel: vi.fn(),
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

    it('sends only what was changed, so that nothing else is replaced', async () => {
        const saved = { ...TEAM_CHANNEL, name: 'Shop alerts' };
        actions.editNotificationChannel.mockResolvedValue({ success: true, channel: saved });
        renderPage([TEAM_CHANNEL]);

        press('Edit');
        expect(await screen.findByLabelText('Incoming Webhook URL')).toHaveValue(OLD_ADDRESS);
        type('Name', 'Shop alerts');
        type('Incoming Webhook URL', NEW_ADDRESS);
        press('Save changes');

        expect(await screen.findByText('Shop alerts')).toBeVisible();
        expect(actions.editNotificationChannel).toHaveBeenCalledWith('channel-1', {
            name: 'Shop alerts',
            details: { webhookUrl: NEW_ADDRESS },
        });
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('never shows a saved token, and keeps it when its field stays empty', async () => {
        actions.editNotificationChannel.mockResolvedValue({
            success: true,
            channel: BOT_CHANNEL,
        });
        renderPage([BOT_CHANNEL]);

        press('Edit');
        expect(await screen.findByLabelText('Bot Token')).toHaveValue('');
        type('Chat ID', '@new');
        press('Save changes');

        await waitFor(() =>
            expect(actions.editNotificationChannel).toHaveBeenCalledWith('channel-2', {
                details: { chatId: '@new' },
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
        expect(actions.editNotificationChannel).not.toHaveBeenCalled();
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
        actions.pauseNotificationChannel.mockResolvedValueOnce({ success: true, channel: paused });
        actions.pauseNotificationChannel.mockResolvedValueOnce({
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
        expect(actions.pauseNotificationChannel.mock.calls).toEqual([
            ['channel-1', true],
            ['channel-1', false],
        ]);
    });

    it('says that a channel could not be paused, also when no answer came', async () => {
        actions.pauseNotificationChannel.mockRejectedValue(new Error('offline'));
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
        actions.editNotificationChannel.mockResolvedValue({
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

    it('shows that a test message was accepted, and that a later one was not', async () => {
        const hint = 'The test message was accepted.';
        actions.sendNotificationChannelTest.mockResolvedValueOnce({
            success: true,
            status: 'delivered',
            verified: true,
        });
        actions.sendNotificationChannelTest.mockResolvedValueOnce({
            success: false,
            error: 'Webhook failed (404): no_service',
            verified: false,
        });
        renderPage([TEAM_CHANNEL]);
        expect(screen.queryByText(hint)).toBeNull();

        press('Test');
        expect(await screen.findByText(hint)).toBeInTheDocument();

        press('Test');
        expect(await screen.findByText('✗ Webhook failed (404): no_service')).toBeVisible();
        expect(screen.queryByText(hint)).toBeNull();
    });

    it('keeps the mark and the page when the answer of a test got lost', async () => {
        actions.sendNotificationChannelTest.mockRejectedValue(new Error('offline'));
        renderPage([{ ...TEAM_CHANNEL, verified: true }]);

        press('Test');

        expect(await screen.findByText(/^✗ /)).toBeVisible();
        expect(screen.getByRole('button', { name: 'Test' })).toBeEnabled();
        expect(screen.getByText('The test message was accepted.')).toBeInTheDocument();
    });

    it('keeps what was typed for a new channel when the connection drops', async () => {
        actions.createNotificationChannel.mockRejectedValue(new Error('offline'));
        renderPage([]);

        press('Add channel');
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'slack-channel' } });
        type('Name', 'Shop alerts');
        type('Incoming Webhook URL', NEW_ADDRESS);
        press('Create channel');

        await waitFor(() =>
            expect(screen.getByRole('button', { name: 'Create channel' })).toBeEnabled(),
        );
        expect(screen.getByLabelText('Name')).toHaveValue('Shop alerts');
        expect(screen.getByLabelText('Incoming Webhook URL')).toHaveValue(NEW_ADDRESS);
    });

    it('gives the actions a line of their own below the name where the table is narrow', async () => {
        actions.sendNotificationChannelTest.mockResolvedValue({
            success: false,
            error: 'no_service',
        });
        renderPage([TEAM_CHANNEL]);

        const actionCell = screen.getByRole('button', { name: 'Edit' }).closest('td');
        expect(actionCell).toHaveClass('@max-2xl:col-span-full');
        expect(actionCell?.closest('tr')).toHaveClass('@max-2xl:grid-cols-subgrid');
        expect(actionCell?.closest('table')?.parentElement).toHaveClass('@container');

        press('Test');
        expect(await screen.findByText(/no_service/)).toHaveClass('basis-full');
    });

    it('says below its name when a channel was last used', async () => {
        const anHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const lastDelivery = {
            id: 'attempt-1',
            status: 'delivered' as const,
            error: null,
            createdAt: anHourAgo,
        };
        actions.sendNotificationChannelTest.mockResolvedValue({
            success: false,
            error: 'no_service',
        });
        renderPage([TEAM_CHANNEL, { ...TEAM_CHANNEL, id: 'channel-2', lastDelivery }]);

        const [, neverUsed, used] = screen.getAllByRole('row');
        expect(within(neverUsed).queryByText(/^Last message/)).toBeNull();
        expect(within(used).getByText('Last message: 1 hour ago')).toBeVisible();

        fireEvent.click(within(used).getByRole('button', { name: 'Test' }));

        // What the test says about the channel is newer.
        await waitFor(() => expect(within(used).queryByText(/^Last message/)).toBeNull());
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
