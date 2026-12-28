import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { NotificationChannel } from '@/lib/api/notification-channels';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const actions = vi.hoisted(() => ({
    createNotificationChannel: vi.fn(),
    sendNotificationChannelTest: vi.fn(),
    deleteNotificationChannel: vi.fn(),
}));
vi.mock('@/app/actions/notification-channels', () => actions);
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { NotificationChannelsSettings } from './NotificationChannelsSettings';

const TEAM_CHANNEL: NotificationChannel = {
    id: 'channel-1',
    userId: 'user-1',
    pluginId: 'slack-channel',
    name: 'Team updates',
    targetConfig: {},
    verified: true,
    disabledAt: null,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
};

function renderPage(locale: string, channels: NotificationChannel[] = [TEAM_CHANNEL]) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <NotificationChannelsSettings initialChannels={channels} />
        </NextIntlClientProvider>,
    );
}

function openGermanDialog(): HTMLElement {
    renderPage('de', []);
    fireEvent.click(screen.getByRole('button', { name: 'Kanal hinzufügen' }));
    return screen.getByRole('dialog', { name: 'Benachrichtigungskanal hinzufügen' });
}

describe('NotificationChannelsSettings', () => {
    beforeEach(() => vi.resetAllMocks());
    afterEach(cleanup);

    it('names the page, the columns and the buttons in the language of the page', () => {
        renderPage('de');

        expect(screen.getByRole('heading', { name: 'Benachrichtigungskanäle' })).toBeVisible();
        expect(screen.getByRole('columnheader', { name: 'Anbieter' })).toBeVisible();
        expect(screen.getByRole('button', { name: 'Testen' })).toBeVisible();
        expect(screen.getByRole('button', { name: 'Entfernen' })).toBeVisible();
    });

    it('keeps the English texts of the page', () => {
        renderPage('en', []);

        expect(screen.getByRole('heading', { name: 'Notification Channels' })).toBeVisible();
        expect(screen.getByText(/^No channels yet\. Add a Discord webhook/)).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Add channel' }));
        const dialog = screen.getByRole('dialog', { name: 'Add notification channel' });
        expect(within(dialog).getByPlaceholderText('My Discord channel')).toBeVisible();
        expect(within(dialog).getByRole('button', { name: 'Create channel' })).toBeVisible();
    });

    it.each([
        ['delivered', '✓ Gesendet (zugestellt)'],
        ['queued', '✓ Gesendet (in der Warteschlange)'],
        ['accepted', '✓ Gesendet (accepted)'],
    ])('says that a test was sent when it is %s', async (status, text) => {
        actions.sendNotificationChannelTest.mockResolvedValue({ success: true, status });
        renderPage('de');
        fireEvent.click(screen.getByRole('button', { name: 'Testen' }));

        expect(await screen.findByText(text)).toBeVisible();
    });

    it('shows why a test failed, or its own text when the API gives no reason', async () => {
        actions.sendNotificationChannelTest.mockResolvedValueOnce({
            success: false,
            error: 'channel disabled',
        });
        actions.sendNotificationChannelTest.mockResolvedValueOnce({ success: false });
        renderPage('de');

        fireEvent.click(screen.getByRole('button', { name: 'Testen' }));
        expect(await screen.findByText('✗ channel disabled')).toBeVisible();

        fireEvent.click(screen.getByRole('button', { name: 'Testen' }));
        expect(await screen.findByText('✗ Test fehlgeschlagen')).toBeVisible();
    });

    it('says in the language of the page that a channel could not be removed', async () => {
        actions.deleteNotificationChannel.mockResolvedValue({ success: false });
        renderPage('de');
        fireEvent.click(screen.getByRole('button', { name: 'Entfernen' }));

        expect(await screen.findByText('✗ Der Kanal konnte nicht entfernt werden')).toBeVisible();
    });

    it('names the field that is still empty', () => {
        const dialog = openGermanDialog();
        const create = within(dialog).getByRole('button', { name: 'Kanal erstellen' });

        fireEvent.click(create);
        expect(within(dialog).getByText('Füllen Sie „Name“ aus.')).toBeVisible();

        fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Team' } });
        fireEvent.click(create);
        expect(within(dialog).getByText('Füllen Sie „Webhook-URL“ aus.')).toBeVisible();
        expect(actions.createNotificationChannel).not.toHaveBeenCalled();
    });

    it.each([
        ['ar', 'قنوات الإشعارات'],
        ['ja', '通知チャンネル'],
    ])('names the page in %s', (locale, title) => {
        renderPage(locale);
        expect(screen.getByRole('heading', { name: title })).toBeVisible();
    });

    it('shows a technical example or value from left to right in every language', () => {
        const dialog = openGermanDialog();
        const provider = within(dialog).getByLabelText('Anbieter');
        fireEvent.change(provider, { target: { value: 'whatsapp-channel' } });
        expect(within(dialog).getByPlaceholderText('+15551234567')).toHaveAttribute('dir', 'ltr');

        fireEvent.change(provider, { target: { value: 'telegram-channel' } });
        const chatId = within(dialog).getByPlaceholderText('@kanal oder numerische ID');
        expect(chatId).not.toHaveAttribute('dir');
        fireEvent.change(chatId, { target: { value: '@team' } });
        expect(chatId).toHaveAttribute('dir', 'ltr');
    });

    it('sends the same provider details in every language', async () => {
        actions.createNotificationChannel.mockResolvedValue({
            success: true,
            channel: TEAM_CHANNEL,
        });
        const dialog = openGermanDialog();
        fireEvent.change(within(dialog).getByLabelText('Anbieter'), {
            target: { value: 'telegram-channel' },
        });
        fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Team' } });
        fireEvent.change(within(dialog).getByLabelText('Bot-Token'), {
            target: { value: 'sample-token' },
        });
        fireEvent.change(within(dialog).getByPlaceholderText('@kanal oder numerische ID'), {
            target: { value: '@team' },
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Kanal erstellen' }));

        expect(await screen.findByText('Team updates')).toBeVisible();
        expect(actions.createNotificationChannel).toHaveBeenCalledWith({
            pluginId: 'telegram-channel',
            name: 'Team',
            targetConfig: { botToken: 'sample-token', chatId: '@team' },
        });
    });
});
