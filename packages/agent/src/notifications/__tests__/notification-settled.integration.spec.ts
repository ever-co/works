import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../../database/__tests__/agent-database-engines.test-helpers';
import { NotificationRepository } from '../../database/repositories/notification.repository';
import { CreditLedgerKind } from '../../entities/credit-ledger-entry.entity';
import { Notification } from '../../entities/notification.entity';
import { User } from '../../entities/user.entity';
import { tellGenerationSucceeded } from '../../services/utils/generation-notice.utils';
import { PaygService } from '../../subscriptions/billing/payg.service';
import { CreditLedgerService } from '../../subscriptions/credits/credit-ledger.service';
import { NotificationService } from '../notification.service';

const PERIOD_END = new Date('2026-12-31T00:00:00.000Z');
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * On a real table: a double says that the key was cleared, and only the table shows whether a
 * notification had that key.
 */
describe.each(agentTestDatabaseEngines())(
    'a notification goes away with its problem ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let table: Repository<Notification>;
        let service: NotificationService;
        let jonas: string;
        let mira: string;

        async function person(name: string): Promise<string> {
            const users = dataSource.getRepository(User);
            const entry = { username: name, email: `${name}@example.com`, password: 'x' };
            const saved = await users.save(users.create(entry as Partial<User>));
            return saved.id;
        }

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            table = dataSource.getRepository(Notification);
            service = new NotificationService(new NotificationRepository(table));
            jonas = await person('settled-jonas');
            mira = await person('settled-mira');
        });

        beforeEach(async () => {
            await table.delete({ userId: jonas });
            await table.delete({ userId: mira });
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        async function openTitles(userId: string): Promise<string[]> {
            const open = await service.getNotifications(userId);
            return open.map((notification) => notification.title).sort();
        }

        it('an unpaid invoice: when it is paid, and the next one is told in the same period', async () => {
            const profile = {
                userId: jonas,
                paygStatus: 'active',
                paygPeriodEnd: PERIOD_END,
            };
            const profiles = {
                updatePayg: async (_userId: string, patch: object) => Object.assign(profile, patch),
            };
            const payg = new PaygService({} as never, profiles as never, {} as never, service);
            const invoice = (state: object) =>
                ({ subscriptionKind: 'payg', totalCents: 380, status: 'open', ...state }) as never;

            await payg.applyInvoice(profile as never, invoice({ paymentFailed: true }));
            expect(await service.getPersistentNotifications(jonas)).toHaveLength(1);

            profile.paygPeriodEnd = new Date('2027-01-31T00:00:00.000Z');
            await payg.applyInvoice(profile as never, invoice({ status: 'paid' }));
            expect(await service.getPersistentNotifications(jonas)).toEqual([]);

            profile.paygPeriodEnd = PERIOD_END;
            await payg.applyInvoice(profile as never, invoice({ paymentFailed: true }));
            expect(await service.getPersistentNotifications(jonas)).toHaveLength(1);
        });

        it('used-up platform credits: with a top-up above zero, not with one below', async () => {
            let balanceAfter = -20;
            const ledger = {
                recordAtomic: async () => ({ status: 'created', entry: { balanceAfter } }),
            };
            const credits = new CreditLedgerService(
                ledger as never,
                {} as never,
                {} as never,
                service,
            );
            const topUp = {
                userId: jonas,
                kind: CreditLedgerKind.PURCHASE,
                amountCredits: 100,
            };
            const used = {
                userId: jonas,
                runId: 'run-1',
                requiredCredits: 40,
                balanceCredits: 0,
            };
            await service.notifyCreditsBalanceExhausted(used);

            await credits.record(topUp);
            expect(await openTitles(jonas)).toEqual(['Credits Balance Exhausted']);

            balanceAfter = 80;
            await credits.record(topUp);
            expect(await openTitles(jonas)).toEqual([]);

            await service.notifyCreditsBalanceExhausted(used);
            expect(await openTitles(jonas)).toEqual(['Credits Balance Exhausted']);
        });

        it('an expired Git sign-in: with a new one, for that provider and that person only', async () => {
            await service.notifyGitAuthExpired(mira, 'GitHub');
            await service.notifyGitAuthExpired(mira, 'Git Provider');
            await service.notifyGitAuthExpired(mira, 'GitLab');
            await service.notifyGitAuthExpired(jonas, 'GitHub');

            await service.settleGitAuthExpired(mira, 'github');

            const [stillOpen, ...others] = await service.getNotifications(mira);
            expect(stillOpen.message).toContain('GitLab');
            expect(others).toEqual([]);
            expect(await openTitles(jonas)).toEqual(['Git Authentication Expired']);

            await service.notifyGitAuthExpired(mira, 'GitHub');
            expect(await service.getNotifications(mira)).toHaveLength(2);
        });

        it('an expired Git sign-in stays when a run works: it may have signed in as somebody else', async () => {
            await service.notifyGitAuthExpired(mira, 'GitHub');

            await tellGenerationSucceeded({
                notificationService: service,
                logger: { warn: jest.fn() },
                user: { id: mira },
                work: { id: 'work-1', name: 'Best Tools', userId: mira },
            });

            expect(await openTitles(mira)).toEqual(['Git Authentication Expired']);
        });

        it('used-up credits at the AI provider: put away by the person, told again after a day', async () => {
            await service.notifyAiCreditsDepleted(jonas, 'OpenAI');
            const [notice] = await service.getNotifications(jonas);
            await service.dismiss(jonas, notice.id);

            await service.notifyAiCreditsDepleted(jonas, 'OpenAI');
            expect(await openTitles(jonas)).toEqual([]);

            const yesterday = new Date(Date.now() - ONE_DAY_MS - 1000);
            await table.update({ id: notice.id }, { createdAt: yesterday });
            await service.notifyAiCreditsDepleted(jonas, 'OpenAI');
            expect(await openTitles(jonas)).toEqual(['AI Credits Depleted']);
        });

        it('a paused schedule: the next pause is told although the first notice was left open', async () => {
            await service.notifySchedulePaused(jonas, 'work-1', 'Tools', 'Too many errors');
            await service.settleSchedulePaused(jonas, 'work-1');
            expect(await openTitles(jonas)).toEqual([]);

            await service.notifySchedulePaused(jonas, 'work-1', 'Tools', 'Too many errors');
            expect(await openTitles(jonas)).toEqual(['Schedule Paused']);
        });
    },
);
