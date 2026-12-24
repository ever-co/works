import { randomUUID } from 'node:crypto';
import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../../../database/__tests__/agent-database-engines.test-helpers';
import { FleetCheckout } from '../../../entities/fleet-checkout.entity';
import { FleetCheckoutRepository } from '../fleet-checkout.repository';
import { FleetCheckoutService } from '../fleet-checkout.service';

/**
 * The ten-minute sweep closes a checkout whose clone never reported back. It
 * runs on a real database because its guard once compared the row's update
 * time, which Postgres keeps to the microsecond while the app reads it to the
 * millisecond: there the sweep left every stuck checkout in "creating".
 */
describe.each(agentTestDatabaseEngines())(
    'FleetCheckoutService.reconcile ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let rows: Repository<FleetCheckout>;
        let checkouts: FleetCheckoutRepository;
        let service: FleetCheckoutService;

        const ELEVEN_MINUTES_AGO = () => new Date(Date.now() - 11 * 60_000);

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            rows = dataSource.getRepository(FleetCheckout);
            checkouts = new FleetCheckoutRepository(rows);
            service = new FleetCheckoutService(
                checkouts,
                {} as never,
                {} as never,
                {} as never,
                {} as never,
            );
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        async function cloneStartedAt(createdAt: Date): Promise<FleetCheckout> {
            const row = await checkouts.create({
                nodeId: randomUUID(),
                userId: randomUUID(),
                path: `/home/nina/ever-works/checkouts/api-${randomUUID()}`,
                kind: 'clone',
                remoteUrl: 'https://github.com/acme/api',
                branch: 'main',
                isolation: 'host',
                state: 'creating',
                createdBy: 'user',
            } as Partial<FleetCheckout>);
            await rows.update(row.id, { createdAt });
            return (await checkouts.findById(row.id)) as FleetCheckout;
        }

        it('marks a clone that never reported back for ten minutes as missing', async () => {
            const stuck = await cloneStartedAt(ELEVEN_MINUTES_AGO());

            await service.reconcile();

            const row = await checkouts.findById(stuck.id);
            expect(row?.state).toBe('missing');
        });

        it('leaves a clone that started a minute ago in creating', async () => {
            const fresh = await cloneStartedAt(new Date(Date.now() - 60_000));

            await service.reconcile();

            const row = await checkouts.findById(fresh.id);
            expect(row?.state).toBe('creating');
        });

        it('does not close a clone that reported ready after the sweep read it', async () => {
            const readBySweep = await cloneStartedAt(ELEVEN_MINUTES_AGO());
            await checkouts.update(readBySweep.id, { state: 'ready' });

            const won = await checkouts.updateIfStateUnchanged(readBySweep, { state: 'missing' });

            expect(won).toBe(false);
            const row = await checkouts.findById(readBySweep.id);
            expect(row?.state).toBe('ready');
        });

        it('closes a stuck clone once when two sweeps run at the same time', async () => {
            const stuck = await cloneStartedAt(ELEVEN_MINUTES_AGO());

            const outcomes = await Promise.all([
                checkouts.updateIfStateUnchanged(stuck, { state: 'missing' }),
                checkouts.updateIfStateUnchanged(stuck, { state: 'missing' }),
            ]);

            expect(outcomes.filter(Boolean)).toHaveLength(1);
        });
    },
);
