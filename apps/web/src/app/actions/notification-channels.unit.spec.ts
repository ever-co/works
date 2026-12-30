import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, getAuthMock } = vi.hoisted(() => ({
    api: { list: vi.fn(), update: vi.fn(), sendTest: vi.fn() },
    getAuthMock: vi.fn(),
}));

vi.mock('@/lib/api/notification-channels', () => ({ notificationChannelsAPI: api }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: getAuthMock }));
vi.mock('next/navigation', () => ({
    redirect: () => {
        throw new Error('NEXT_REDIRECT');
    },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { revalidatePath } from 'next/cache';
import {
    editNotificationChannel,
    pauseNotificationChannel,
    sendNotificationChannelTest,
} from './notification-channels';

const SAVED = {
    id: 'channel-1',
    targetConfig: { botToken: 'token-of-another-tab', chatId: '@old', threadId: '7' },
};

describe('changing a notification channel', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        getAuthMock.mockResolvedValue({ id: 'user-1' });
        api.list.mockResolvedValue([{ id: 'channel-2', targetConfig: {} }, SAVED]);
        api.update.mockResolvedValue(SAVED);
    });

    it('puts the changed fields into the details that are saved now', async () => {
        const result = await editNotificationChannel('channel-1', { details: { chatId: '@new' } });

        expect(result).toEqual({ success: true, channel: SAVED });
        expect(api.list).toHaveBeenCalledWith({ includeDisabled: true });
        expect(api.update).toHaveBeenCalledWith('channel-1', {
            targetConfig: { botToken: 'token-of-another-tab', chatId: '@new', threadId: '7' },
        });
    });

    it('saves nothing when the saved details could not be read', async () => {
        api.list.mockRejectedValue(new Error('offline'));

        const result = await editNotificationChannel('channel-1', { details: { chatId: '@new' } });

        expect(result.success).toBe(false);
        expect(api.update).not.toHaveBeenCalled();
    });

    it('leaves the details out when only the name or the pause changes', async () => {
        await editNotificationChannel('channel-1', { name: 'Shop alerts' });
        await pauseNotificationChannel('channel-1', true);

        expect(api.list).not.toHaveBeenCalled();
        expect(api.update.mock.calls).toEqual([
            ['channel-1', { name: 'Shop alerts' }],
            ['channel-1', { disabled: true }],
        ]);
    });

    it('asks a signed-out person to sign in first', async () => {
        getAuthMock.mockResolvedValue(null);

        await expect(editNotificationChannel('channel-1', { name: 'x' })).rejects.toThrow(
            'NEXT_REDIRECT',
        );
        await expect(pauseNotificationChannel('channel-1', true)).rejects.toThrow('NEXT_REDIRECT');
        expect(api.update).not.toHaveBeenCalled();
    });
});

it('reads the channels again after a test, which can change the "Verified" mark', async () => {
    vi.resetAllMocks();
    getAuthMock.mockResolvedValue({ id: 'user-1' });
    api.sendTest.mockResolvedValue({ status: 'delivered', verified: true });

    const result = await sendNotificationChannelTest('channel-1');

    expect(result).toMatchObject({ success: true, verified: true });
    expect(revalidatePath).toHaveBeenCalledWith('/', 'layout');
});
