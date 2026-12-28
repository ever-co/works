import { DataSource } from 'typeorm';
import { NotificationChannel } from '../../../entities/notification-channel.entity';
import { NotificationChannelDeliveryLog } from '../../../entities/notification-channel-delivery-log.entity';
import { User } from '../../../entities/user.entity';
import { ENTITIES } from '../../_entities-inventory';
import { NotificationChannelDeliveryLogRepository } from '../notification-channel-delivery-log.repository';

const OWNER = '11111111-1111-4111-8111-111111111111';
const STRANGER = '22222222-2222-4222-8222-222222222222';
const CHANNEL = '33333333-3333-4333-8333-333333333333';
const OTHER_CHANNEL = '44444444-4444-4444-8444-444444444444';
const UNUSED_CHANNEL = '55555555-5555-4555-8555-555555555555';

describe('NotificationChannelDeliveryLogRepository (real database)', () => {
    let dataSource: DataSource;
    let deliveries: NotificationChannelDeliveryLogRepository;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
            logging: false,
        });
        await dataSource.initialize();
        deliveries = new NotificationChannelDeliveryLogRepository(
            dataSource.getRepository(NotificationChannelDeliveryLog),
        );
        await insertUser(OWNER, 'omar');
        await insertUser(STRANGER, 'lena');
        await insertChannel(CHANNEL, 'Team alerts');
        await insertChannel(OTHER_CHANNEL, 'Ops alerts');
        await insertChannel(UNUSED_CHANNEL, 'New alerts');
        await insertAttempt(CHANNEL, 'first', '2026-12-01T09:00:00Z');
        await insertAttempt(CHANNEL, 'third', '2026-12-03T09:00:00Z');
        await insertAttempt(CHANNEL, 'second', '2026-12-02T09:00:00Z');
        await insertAttempt(OTHER_CHANNEL, 'elsewhere', '2026-12-04T09:00:00Z');
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    async function insertUser(id: string, username: string): Promise<void> {
        await dataSource.getRepository(User).insert({
            id,
            username,
            slug: username,
            email: `${username}@example.com`,
            password: 'not-a-real-hash',
            registrationProvider: 'local',
            isActive: true,
        } as Partial<User>);
    }

    async function insertChannel(id: string, name: string): Promise<void> {
        await dataSource.getRepository(NotificationChannel).save({
            id,
            userId: OWNER,
            pluginId: 'slack-channel',
            name,
            targetConfig: {},
            verified: false,
        });
    }

    async function insertAttempt(
        channelId: string,
        messageRef: string,
        createdAt: string,
    ): Promise<void> {
        await dataSource.getRepository(NotificationChannelDeliveryLog).save({
            channelId,
            messageRef,
            status: 'failed',
            attemptCount: 1,
            createdAt: new Date(createdAt),
        });
    }

    it('gives the owner the newest attempts of that channel first, up to the limit', async () => {
        const all = await deliveries.findRecentByChannel(CHANNEL, OWNER);
        const newestTwo = await deliveries.findRecentByChannel(CHANNEL, OWNER, 2);

        expect(all.map((row) => row.messageRef)).toEqual(['third', 'second', 'first']);
        expect(newestTwo.map((row) => row.messageRef)).toEqual(['third', 'second']);
    });

    it('gives nothing to somebody who does not own the channel', async () => {
        await expect(deliveries.findRecentByChannel(CHANNEL, STRANGER)).resolves.toEqual([]);
        await expect(deliveries.findLastOfEachChannel(STRANGER)).resolves.toEqual([]);
    });

    it('gives the newest attempt of each channel, and nothing for a channel without one', async () => {
        const last = await deliveries.findLastOfEachChannel(OWNER);

        const refs = Object.fromEntries(last.map((row) => [row.channelId, row.messageRef]));
        expect(last).toHaveLength(2);
        expect(refs).toEqual({ [CHANNEL]: 'third', [OTHER_CHANNEL]: 'elsewhere' });
    });
});
