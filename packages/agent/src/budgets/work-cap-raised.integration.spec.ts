import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../database/__tests__/agent-database-engines.test-helpers';
import { NotificationRepository } from '../database/repositories/notification.repository';
import { WorkBudgetAlertStateRepository } from '../database/repositories/work-budget-alert-state.repository';
import { WorkBudgetRepository } from '../database/repositories/work-budget.repository';
import { Notification } from '../entities/notification.entity';
import { PluginUsageCapability } from '../entities/plugin-usage-event.entity';
import { User } from '../entities/user.entity';
import { WorkBudgetAlertState } from '../entities/work-budget-alert-state.entity';
import { WorkBudget, WorkBudgetScope } from '../entities/work-budget.entity';
import { Work } from '../entities/work.entity';
import { NotificationService } from '../notifications/notification.service';
import { BudgetGuardService } from './budget-guard.service';
import type { BudgetThresholdCrossedEvent } from './budget-threshold-crossed.event';
import { BudgetService } from './budget.service';

const DECEMBER = new Date('2026-12-10T12:00:00.000Z');

describe.each(agentTestDatabaseEngines())(
    'the cap of a Work was changed ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let notices: Repository<Notification>;
        let budgets: WorkBudgetRepository;
        let guard: BudgetGuardService;
        let notificationService: NotificationService;
        let budgetId: string;
        let workId: string;
        let anna: string;
        let ben: string;
        let spentCents: number;
        let told: BudgetThresholdCrossedEvent[];

        async function person(name: string): Promise<string> {
            const users = dataSource.getRepository(User);
            const entry = { username: name, email: `${name}@example.com`, password: 'x' };
            const saved = await users.save(users.create(entry as Partial<User>));
            return saved.id;
        }

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            notices = dataSource.getRepository(Notification);
            anna = await person('raised-cap-anna');
            ben = await person('raised-cap-ben');
            const works = dataSource.getRepository(Work);
            const work = await works.save(
                works.create({
                    name: 'Tools',
                    slug: 'raised-cap-tools',
                    description: '',
                    userId: anna,
                } as Partial<Work>),
            );
            workId = work.id;
            budgets = new WorkBudgetRepository(dataSource.getRepository(WorkBudget));
            notificationService = new NotificationService(new NotificationRepository(notices));
            const usage = { getTotalSpendCents: async () => spentCents };
            const events = {
                emit: (_name: string, event: BudgetThresholdCrossedEvent) => told.push(event),
            };
            guard = new BudgetGuardService(
                new BudgetService(budgets, usage as never),
                new WorkBudgetAlertStateRepository(dataSource.getRepository(WorkBudgetAlertState)),
                events as never,
            );
        });

        beforeEach(async () => {
            told = [];
            const budget = await budgets.create({
                workId,
                scope: WorkBudgetScope.GLOBAL,
                monthlyCapCents: 5000,
                currency: 'usd',
                allowOverage: true,
            });
            budgetId = budget.id;
        });

        afterEach(async () => {
            await budgets.delete(budgetId);
            await notices.delete({ userId: anna });
            await notices.delete({ userId: ben });
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        /** One AI call of a person, with what the Work has spent until then. */
        async function call(userId: string, spent: number): Promise<string[]> {
            spentCents = spent;
            told = [];
            const capability = PluginUsageCapability.AI;
            await guard.checkBudget(workId, userId, capability, 'openai', { now: DECEMBER });
            for (const event of told) {
                await notificationService.notifyBudgetThresholdCrossed({
                    userId: event.userId,
                    workId,
                    budgetId,
                    threshold: event.threshold,
                    scope: WorkBudgetScope.GLOBAL,
                    currentSpendCents: event.currentSpendCents,
                    capCents: event.capCents,
                    currency: event.currency,
                    periodStart: event.periodStart,
                });
            }
            return told.map((event) => event.threshold);
        }

        async function changeCap(monthlyCapCents: number): Promise<void> {
            const budget = await budgets.update(budgetId, { monthlyCapCents });
            const unreached = await guard.forgetUnreachedThresholds(budget, DECEMBER);
            await notificationService.settleWorkBudgetThresholds(budgetId, unreached);
        }

        async function openTitles(userId: string): Promise<string[]> {
            const open = await notificationService.getNotifications(userId);
            return open.map((notice) => notice.title).sort();
        }

        it('tells about each threshold of the raised cap, and the old notices go', async () => {
            expect(await call(anna, 4000)).toEqual(['75']);
            expect(await call(ben, 5000)).toEqual(['90', '100']);
            expect(await call(anna, 5000)).toEqual([]);

            await changeCap(10_000);
            expect(await openTitles(anna)).toEqual([]);
            expect(await openTitles(ben)).toEqual([]);

            expect(await call(anna, 6000)).toEqual([]);
            expect(await call(anna, 10_000)).toEqual(['75', '90', '100']);
            expect(await openTitles(anna)).toEqual([
                'Budget at 75%',
                'Budget at 90%',
                'Budget cap reached',
            ]);
        });

        it('keeps what is still reached under a cap that was raised a little', async () => {
            await call(anna, 5000);

            await changeCap(5500);

            expect(await openTitles(anna)).toEqual(['Budget at 75%', 'Budget at 90%']);
            expect(await call(anna, 5500)).toEqual(['100']);
        });

        it('tells again when the cap goes back to the old amount', async () => {
            await call(anna, 5000);
            await changeCap(10_000);
            await changeCap(5000);

            expect(await call(anna, 5000)).toEqual(['75', '90', '100']);
            expect(await openTitles(anna)).toHaveLength(3);
        });

        it('leaves the notices of another budget, and takes all of a deleted one', async () => {
            await call(anna, 5000);

            await notificationService.settleWorkBudget('another-budget');
            expect(await openTitles(anna)).toHaveLength(3);

            await notificationService.settleWorkBudget(budgetId);
            expect(await openTitles(anna)).toEqual([]);
        });
    },
);
