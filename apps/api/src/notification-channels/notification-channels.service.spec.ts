jest.mock('@ever-works/agent/facades', () => ({
    NotificationChannelFacadeService: class NotificationChannelFacadeService {},
}));
jest.mock('@ever-works/agent/database', () => ({
    NotificationChannelRepository: class NotificationChannelRepository {},
    NotificationChannelDeliveryLogRepository: class NotificationChannelDeliveryLogRepository {},
}));

import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type {
    NotificationChannelDeliveryLogRepository,
    NotificationChannelRepository,
} from '@ever-works/agent/database';
import type { NotificationChannel } from '@ever-works/agent/entities';
import type { NotificationChannelFacadeService } from '@ever-works/agent/facades';
import { NotificationChannelsService } from './notification-channels.service';

const OWNER = 'user-1';
const WEBHOOK_URL = 'https://hooks.example.com/services/T000/B000/sample-hook-part';
const BOT_TOKEN = '123456789:sample-bot-token-of-a-test-channel';

function channel(patch: Partial<NotificationChannel> = {}): NotificationChannel {
    return {
        id: 'ch-1',
        userId: OWNER,
        pluginId: 'slack-channel',
        name: 'Team alerts',
        targetConfig: { webhookUrl: WEBHOOK_URL },
        disabledAt: null,
        ...patch,
    } as NotificationChannel;
}

function failedAttempt(errorMessage: string | null) {
    return {
        id: 'attempt-1',
        channelId: 'ch-1',
        messageRef: 'message-1',
        status: 'failed',
        errorMessage,
        createdAt: new Date('2026-12-20T09:00:00Z'),
    };
}

describe('NotificationChannelsService', () => {
    const channels = {
        findActiveByUser: jest.fn(),
        findAllByUser: jest.fn(),
        findByIdForUser: jest.fn(),
        save: jest.fn(),
        update: jest.fn(),
    };
    const facade = { sendDirect: jest.fn() };
    const deliveries = { findRecentByChannel: jest.fn(), findLastOfEachChannel: jest.fn() };
    const service = new NotificationChannelsService(
        channels as unknown as NotificationChannelRepository,
        facade as unknown as NotificationChannelFacadeService,
        deliveries as unknown as NotificationChannelDeliveryLogRepository,
    );

    beforeEach(() => {
        jest.resetAllMocks();
        channels.findByIdForUser.mockResolvedValue(channel());
    });

    it('gives the owner the last 20 attempts with the reason of a failure', async () => {
        deliveries.findRecentByChannel.mockResolvedValue([
            failedAttempt('Webhook failed (404): no_service'),
        ]);

        await expect(service.listDeliveries(OWNER, 'ch-1')).resolves.toEqual([
            {
                id: 'attempt-1',
                status: 'failed',
                error: 'Webhook failed (404): no_service',
                createdAt: new Date('2026-12-20T09:00:00Z'),
            },
        ]);
        expect(deliveries.findRecentByChannel).toHaveBeenCalledWith('ch-1', OWNER, 20);
    });

    it('answers "not found" for a channel of somebody else, without reading its log', async () => {
        channels.findByIdForUser.mockResolvedValue(null);

        await expect(service.listDeliveries('user-2', 'ch-1')).rejects.toBeInstanceOf(
            NotFoundException,
        );
        expect(deliveries.findRecentByChannel).not.toHaveBeenCalled();
    });

    it.each([
        ['the saved address', `POST ${WEBHOOK_URL} answered 404`, 'sample-hook-part'],
        ['only its path', 'POST /services/T000/B000/sample-hook-part: 404', 'sample-hook-part'],
        [
            'an address saved before',
            'POST https://hooks.example.com/services/old-part?key=old-key: 404',
            'old-',
        ],
        ['a sign-in part', 'POST https://omar:old-pass@hooks.example.com failed', 'old-pass'],
        ['a bot token', `request to /bot${BOT_TOKEN}/sendMessage failed`, 'sample-bot-token'],
    ])('keeps %s out of the reason', async (_case, errorMessage, secret) => {
        deliveries.findRecentByChannel.mockResolvedValue([failedAttempt(errorMessage)]);

        const [attempt] = await service.listDeliveries(OWNER, 'ch-1');

        expect(attempt.error).not.toContain(secret);
        expect(attempt.error).toMatch(/404|failed/);
    });

    it('keeps an address in the reason that names only a host', async () => {
        const reason = 'webhookUrl must start with https://hooks.example.com/ (404)';
        deliveries.findRecentByChannel.mockResolvedValue([failedAttempt(reason)]);

        const [attempt] = await service.listDeliveries(OWNER, 'ch-1');

        expect(attempt.error).toBe(reason);
    });

    it('lists paused channels with the last attempt of each, the oldest channel first', async () => {
        const paused = channel({ id: 'ch-2', disabledAt: new Date('2026-12-21T09:00:00Z') });
        channels.findAllByUser.mockResolvedValue([paused, channel()]);
        deliveries.findLastOfEachChannel.mockResolvedValue([
            failedAttempt(`POST ${WEBHOOK_URL} answered 404`),
        ]);

        const listed = await service.listWithPaused(OWNER);

        expect(listed.map((row) => row.id)).toEqual(['ch-1', 'ch-2']);
        expect(listed.map((row) => row.lastDelivery?.status)).toEqual(['failed', undefined]);
        expect(listed[0].lastDelivery?.error).not.toContain('sample-hook-part');
        expect(deliveries.findLastOfEachChannel).toHaveBeenCalledWith(OWNER);
        expect(deliveries.findRecentByChannel).not.toHaveBeenCalled();
    });

    it('does not add a second channel with the name of a paused one', async () => {
        const paused = channel({ disabledAt: new Date('2026-12-21T09:00:00Z') });
        const input = { pluginId: 'slack-channel', name: 'Team alerts', targetConfig: {} };
        channels.findAllByUser.mockResolvedValue([paused]);

        await expect(service.create(OWNER, input)).rejects.toBeInstanceOf(ConflictException);
        expect(channels.save).not.toHaveBeenCalled();

        await service.create(OWNER, { ...input, pluginId: 'discord-channel' });
        expect(channels.save).toHaveBeenCalledTimes(1);
    });

    it('counts only the active channels for the limit of 50', async () => {
        const input = { pluginId: 'slack-channel', name: 'One more', targetConfig: {} };
        const fifty = Array.from({ length: 50 }, (_, i) =>
            channel({ id: `ch-${i}`, name: `${i}` }),
        );
        channels.findAllByUser.mockResolvedValue(fifty);

        await expect(service.create(OWNER, input)).rejects.toBeInstanceOf(BadRequestException);

        channels.findAllByUser.mockResolvedValue([
            ...fifty.slice(1),
            channel({ id: 'ch-0', name: '0', disabledAt: new Date('2026-12-21T09:00:00Z') }),
        ]);
        await service.create(OWNER, input);
        expect(channels.save).toHaveBeenCalledTimes(1);
    });

    it('refuses a name that another channel of the same provider has', async () => {
        channels.findAllByUser.mockResolvedValue([
            channel(),
            channel({ id: 'ch-2', name: 'Ops alerts' }),
            channel({ id: 'ch-3', name: 'Shop alerts', pluginId: 'discord-channel' }),
        ]);

        await expect(service.update(OWNER, 'ch-1', { name: 'Ops alerts' })).rejects.toBeInstanceOf(
            ConflictException,
        );
        expect(channels.update).not.toHaveBeenCalled();

        await service.update(OWNER, 'ch-1', { name: 'Shop alerts' });
        expect(channels.update).toHaveBeenCalledWith('ch-1', { name: 'Shop alerts' });
    });

    describe('the mark "Verified"', () => {
        const ACCEPTED = { channelId: 'ch-1', pluginId: 'slack-channel', status: 'delivered' };
        const REFUSED = { ...ACCEPTED, status: 'failed', error: 'Webhook failed (404)' };

        it('is set by a test message the provider accepted', async () => {
            channels.findByIdForUser.mockResolvedValue(channel({ verified: false }));
            facade.sendDirect.mockResolvedValue(ACCEPTED);

            const answer = await service.sendTest(OWNER, 'ch-1');

            expect(answer).toMatchObject({ status: 'delivered', verified: true });
            expect(channels.update).toHaveBeenCalledWith('ch-1', { verified: true });
        });

        it('goes away when a later test fails, and the reason is told', async () => {
            channels.findByIdForUser.mockResolvedValue(channel({ verified: true }));
            facade.sendDirect.mockResolvedValue(REFUSED);

            const answer = await service.sendTest(OWNER, 'ch-1');

            expect(answer).toMatchObject({ error: 'Webhook failed (404)', verified: false });
            expect(channels.update).toHaveBeenCalledWith('ch-1', { verified: false });
        });

        it('says nothing about an address that was replaced while the test ran', async () => {
            const replaced = channel({ targetConfig: { webhookUrl: 'https://hooks.example.com' } });
            channels.findByIdForUser.mockResolvedValueOnce(channel({ verified: false }));
            channels.findByIdForUser.mockResolvedValueOnce({ ...replaced, verified: false });
            facade.sendDirect.mockResolvedValue(ACCEPTED);

            const answer = await service.sendTest(OWNER, 'ch-1');

            expect(answer.verified).toBe(false);
            expect(channels.update).not.toHaveBeenCalled();
        });

        it('stays while a channel is paused, because nothing is sent then', async () => {
            const paused = channel({
                verified: true,
                disabledAt: new Date('2026-12-21T09:00:00Z'),
            });
            channels.findByIdForUser.mockResolvedValue(paused);
            facade.sendDirect.mockResolvedValue(REFUSED);

            const answer = await service.sendTest(OWNER, 'ch-1');

            expect(answer.verified).toBe(true);
            expect(channels.update).not.toHaveBeenCalled();
        });

        it('goes away with new delivery details, not with the same ones or a new name', async () => {
            channels.findAllByUser.mockResolvedValue([channel()]);
            const newAddress = { webhookUrl: 'https://hooks.example.com/services/new' };

            await service.update(OWNER, 'ch-1', { targetConfig: newAddress });
            await service.update(OWNER, 'ch-1', { targetConfig: { webhookUrl: WEBHOOK_URL } });
            await service.update(OWNER, 'ch-1', { name: 'Shop alerts' });

            expect(channels.update.mock.calls.map(([, patch]) => patch)).toEqual([
                { targetConfig: newAddress, verified: false },
                { targetConfig: { webhookUrl: WEBHOOK_URL } },
                { name: 'Shop alerts' },
            ]);
        });
    });
});
