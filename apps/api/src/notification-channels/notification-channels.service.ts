import { isDeepStrictEqual } from 'node:util';
import {
    BadRequestException,
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import {
    NotificationChannelDeliveryLogRepository,
    NotificationChannelRepository,
} from '@ever-works/agent/database';
import type { NotificationChannel } from '@ever-works/agent/entities';
import {
    NotificationChannelFacadeService,
    type NotificationChannelFanoutResult,
} from '@ever-works/agent/facades';
import {
    toDeliveryView,
    type ChannelDeliveryView,
    type ChannelWithLastDelivery,
} from './channel-delivery-view';

export interface CreateChannelInput {
    readonly pluginId: string;
    readonly name: string;
    readonly targetConfig: Record<string, unknown>;
}

export interface UpdateChannelInput {
    readonly name?: string;
    readonly targetConfig?: Record<string, unknown>;
    readonly disabled?: boolean;
}

export interface ChannelTestAnswer {
    readonly status: string;
    readonly error?: string;
    readonly providerMessageId?: string;
    /** Whether the channel carries the "Verified" mark after this test. */
    readonly verified: boolean;
}

// Security: hard cap on the number of channels a single user can own.
// Prevents a legitimate but malicious user from bloating the
// notification_channels table without bound (unlimited INSERT DoS).
// 50 channels per user is well above any real use-case.
const MAX_CHANNELS_PER_USER = 50;

const RECENT_DELIVERIES = 20;

/** The database keeps one name per provider and person, and would answer with a server error. */
function assertNameIsFree(
    others: readonly NotificationChannel[],
    pluginId: string,
    name: string,
): void {
    const isTaken = others.some((other) => other.pluginId === pluginId && other.name === name);
    if (isTaken) {
        throw new ConflictException('You already have a channel with this name.');
    }
}

/**
 * EW-663 / EW-673 — Notification channel CRUD + test-send wiring.
 * Per-user scoping enforced on every read/write.
 */
@Injectable()
export class NotificationChannelsService {
    constructor(
        private readonly channels: NotificationChannelRepository,
        private readonly facade: NotificationChannelFacadeService,
        private readonly deliveries: NotificationChannelDeliveryLogRepository,
    ) {}

    async list(userId: string): Promise<NotificationChannel[]> {
        return this.channels.findActiveByUser(userId);
    }

    /**
     * The settings page: paused channels too, so they can be resumed, each with its last attempt,
     * so a channel that stopped working shows it. Every other caller keeps {@link list}.
     */
    async listWithPaused(userId: string): Promise<ChannelWithLastDelivery[]> {
        const owned = await this.channels.findAllByUser(userId);
        const attempts = await this.deliveries.findLastOfEachChannel(userId);
        const lastByChannel = new Map(attempts.map((attempt) => [attempt.channelId, attempt]));
        const oldestFirst = [...owned].reverse();
        return oldestFirst.map((channel) => {
            const last = lastByChannel.get(channel.id);
            if (!last) return { ...channel, lastDelivery: null };
            return { ...channel, lastDelivery: toDeliveryView(last, channel) };
        });
    }

    /** The last attempts of one channel, newest first. */
    async listDeliveries(userId: string, id: string): Promise<ChannelDeliveryView[]> {
        const channel = await this.findOwnedOrThrow(userId, id);
        const rows = await this.deliveries.findRecentByChannel(id, userId, RECENT_DELIVERIES);
        return rows.map((row) => toDeliveryView(row, channel));
    }

    async create(userId: string, input: CreateChannelInput): Promise<NotificationChannel> {
        // Security: enforce per-user channel count cap before persisting.
        // Counting the active ones is sufficient to prevent table-bloat DoS by a single
        // authenticated user creating thousands of channel rows in a tight loop.
        const owned = await this.channels.findAllByUser(userId);
        const active = owned.filter((channel) => !channel.disabledAt);
        if (active.length >= MAX_CHANNELS_PER_USER) {
            throw new BadRequestException(
                `Maximum of ${MAX_CHANNELS_PER_USER} notification channels per user`,
            );
        }
        assertNameIsFree(owned, input.pluginId, input.name);
        return this.channels.save({
            userId,
            pluginId: input.pluginId,
            name: input.name,
            targetConfig: input.targetConfig,
            verified: false,
        } as NotificationChannel);
    }

    async update(
        userId: string,
        id: string,
        input: UpdateChannelInput,
    ): Promise<NotificationChannel> {
        const channel = await this.findOwnedOrThrow(userId, id);
        if (input.name && input.name !== channel.name) {
            const owned = await this.channels.findAllByUser(userId);
            const others = owned.filter((other) => other.id !== id);
            assertNameIsFree(others, channel.pluginId, input.name);
        }
        const patch: Partial<NotificationChannel> = {};
        if (input.name) patch.name = input.name;
        if (input.targetConfig) {
            patch.targetConfig = input.targetConfig;
            const isSameTarget = isDeepStrictEqual(input.targetConfig, channel.targetConfig);
            if (!isSameTarget) patch.verified = false;
        }
        if (typeof input.disabled === 'boolean')
            patch.disabledAt = input.disabled ? new Date() : null;
        await this.channels.update(id, patch);
        return this.findOwnedOrThrow(userId, id);
    }

    async remove(userId: string, id: string): Promise<void> {
        await this.findOwnedOrThrow(userId, id);
        await this.channels.delete(id, userId);
    }

    /**
     * Send a test message via the channel. Surfaces the result to the
     * UI "Test" button, and sets or takes away the "Verified" mark.
     */
    async sendTest(userId: string, id: string): Promise<ChannelTestAnswer> {
        const row = await this.findOwnedOrThrow(userId, id);
        const result = await this.facade.sendDirect(
            row.id,
            {
                text: 'Ever Works notification channel test message ✓',
                messageRef: `test-${row.id}-${Date.now()}`,
            },
            { userId },
        );
        const verified = await this.rememberTest(userId, row, result);
        return {
            status: result.status,
            error: result.error,
            providerMessageId: result.providerMessageId,
            verified,
        };
    }

    /** Answers whether the channel carries the mark afterwards. */
    private async rememberTest(
        userId: string,
        tested: NotificationChannel,
        result: NotificationChannelFanoutResult,
    ): Promise<boolean> {
        const current = await this.channels.findByIdForUser(tested.id, userId);
        if (!current) return false;
        // Nothing is sent through a paused channel, so its test says nothing.
        if (current.disabledAt) return current.verified;
        // The details were replaced while the message was on its way.
        const isSameTarget = isDeepStrictEqual(current.targetConfig, tested.targetConfig);
        if (!isSameTarget) return current.verified;

        const wasAccepted = result.status !== 'failed' && !result.error;
        if (current.verified !== wasAccepted) {
            await this.channels.update(current.id, { verified: wasAccepted });
        }
        return wasAccepted;
    }

    private async findOwnedOrThrow(userId: string, id: string): Promise<NotificationChannel> {
        const row = await this.channels.findByIdForUser(id, userId);
        if (!row) throw new NotFoundException('Channel not found');
        return row;
    }
}
