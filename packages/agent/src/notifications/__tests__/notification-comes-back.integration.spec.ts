import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../../database/__tests__/agent-database-engines.test-helpers';
import { NotificationRepository } from '../../database/repositories/notification.repository';
import { Notification } from '../../entities/notification.entity';
import { User } from '../../entities/user.entity';
import { NotificationService } from '../notification.service';

const ONE_HOUR_MS = 60 * 60 * 1000;
const OCTOBER = new Date('2026-10-01T00:00:00.000Z');
const NOVEMBER = new Date('2026-11-01T00:00:00.000Z');

/**
 * A dismissed notification keeps its key, and the table allows one row per
 * person and key. On a real table, because only its index shows the difference.
 */
describe.each(agentTestDatabaseEngines())(
    'a notification that was put away comes back ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let table: Repository<Notification>;
        let userId: string;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            table = dataSource.getRepository(Notification);
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'capped-work-owner',
                    email: 'capped-work-owner@example.com',
                    password: 'x',
                } as Partial<User>),
            );
            userId = user.id;
        });

        beforeEach(() => table.delete({ userId }));

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        /** One API server: its own service on the shared table. */
        function server() {
            const emit = jest.fn();
            const repository = new NotificationRepository(table);
            const service = new NotificationService(repository, { emit } as never);
            return { emit, repository, service };
        }

        async function putAway(): Promise<void> {
            await table.update({ userId }, { isDismissed: true });
        }

        async function isOpenPerRow(): Promise<boolean[]> {
            const rows = await table.find({ where: { userId }, order: { isDismissed: 'DESC' } });
            return rows.map((row) => !row.isDismissed);
        }

        const crossed = (periodStart: Date) => ({
            userId,
            workId: 'work-1',
            budgetId: 'budget-1',
            threshold: '90' as const,
            scope: 'global' as const,
            currentSpendCents: 4600,
            capCents: 5000,
            currency: 'usd',
            periodStart,
        });

        it('tells about the cap of a Work once a month', async () => {
            const { emit, service } = server();
            await service.notifyBudgetThresholdCrossed(crossed(OCTOBER));
            await putAway();

            await service.notifyBudgetThresholdCrossed(crossed(OCTOBER));
            expect(await isOpenPerRow()).toEqual([false]);

            await service.notifyBudgetThresholdCrossed(crossed(NOVEMBER));
            expect(await isOpenPerRow()).toEqual([false, true]);
            const isRepeated = emit.mock.calls.map(([, payload]) => payload.deduplicated);
            expect(isRepeated).toEqual([false, true, false]);
        });

        it('tells about the cap of the account again when it was raised', async () => {
            const { service } = server();
            const near = {
                userId,
                threshold: 80 as const,
                currentSpendCents: 4000,
                capCents: 5000,
                currency: 'usd',
                allowOverage: false,
                periodStart: OCTOBER,
            };
            await service.notifyAccountBudgetThreshold(near);
            await putAway();

            await service.notifyAccountBudgetThreshold({ ...near, currentSpendCents: 4100 });
            expect(await isOpenPerRow()).toEqual([false]);

            const raised = { ...near, currentSpendCents: 8000, capCents: 10_000 };
            await service.notifyAccountBudgetThreshold(raised);
            expect(await isOpenPerRow()).toEqual([false, true]);
        });

        it('tells about a failing AI provider again after a day, not after every call', async () => {
            const { service } = server();
            await service.notifyAiProviderError(userId, 'OpenAI', 'Overloaded');
            await putAway();

            await service.notifyAiProviderError(userId, 'OpenAI', 'Overloaded');
            expect(await isOpenPerRow()).toEqual([false]);

            await table.update({ userId }, { createdAt: new Date(Date.now() - 25 * ONE_HOUR_MS) });
            await service.notifyAiProviderError(userId, 'OpenAI', 'Overloaded');
            expect(await isOpenPerRow()).toEqual([false, true]);
        });

        it('tells about each pause of a schedule, and never doubles an open notification', async () => {
            const { service } = server();
            await service.notifySchedulePaused(userId, 'work-1', 'Tools', 'Too many errors');
            await putAway();

            await service.notifySchedulePaused(userId, 'work-1', 'Tools', 'Too many errors');
            await service.notifySchedulePaused(userId, 'work-1', 'Tools', 'Too many errors');

            expect(await isOpenPerRow()).toEqual([false, true]);
        });

        it('writes one notification when two servers tell the same at once', async () => {
            const first = server();
            const second = server();
            await first.service.notifySchedulePaused(userId, 'work-1', 'Tools', 'Too many errors');
            await putAway();
            const seenByBoth = await table.findOneByOrFail({ userId });
            jest.spyOn(second.repository, 'findByDeduplicationKey').mockResolvedValueOnce(
                seenByBoth,
            );

            await first.service.notifySchedulePaused(userId, 'work-1', 'Tools', 'Too many errors');
            await second.service.notifySchedulePaused(userId, 'work-1', 'Tools', 'Too many errors');

            expect(await isOpenPerRow()).toEqual([false, true]);
        });
    },
);
