import { DataSource } from 'typeorm';
import { DistributedTaskLockService } from '../../cache/distributed-task-lock.service';
import { CacheEntry } from '../../entities/cache.entity';
import { SubscriptionStatus } from '../../entities/user-subscription.entity';
import { SeatsService } from './seats.service';
import { StripeBillingProvider } from './stripe-billing.provider';

interface Item {
    id: string;
    quantity: number;
    price: { lookup_key: string };
}

const PLAN = {
    code: 'standard',
    hosting: 'cloud',
    seatsIncluded: 25,
    seatMonthlyPrice: '17',
};
const PLAN_ITEM = {
    id: 'si_plan',
    quantity: 1,
    price: { lookup_key: 'ever_works_cloud_pro_monthly' },
};

/** A subscription that keeps its items, and takes a moment for every call. */
function subscriptionAtProvider() {
    const items: Item[] = [PLAN_ITEM];
    const soon = () => new Promise((resolve) => setTimeout(resolve, 20));
    const client = {
        prices: { list: async () => ({ data: [{ id: 'price_seat' }] }) },
        subscriptions: {
            retrieve: async () => {
                await soon();
                return { id: 'sub_plan', status: 'active', items: { data: [...items] } };
            },
        },
        subscriptionItems: {
            create: async ({ quantity }: { quantity: number }) => {
                await soon();
                const price = { lookup_key: 'ever_works_cloud_pro_seat_monthly' };
                items.push({ id: `si_seat_${items.length}`, quantity, price });
            },
            update: async (id: string, { quantity }: { quantity: number }) => {
                await soon();
                const index = items.findIndex((item) => item.id === id);
                items[index] = { ...items[index], quantity };
            },
            del: async (id: string) => {
                await soon();
                const index = items.findIndex((item) => item.id === id);
                items.splice(index, 1);
            },
        },
    };
    const billedSeats = () => items.filter((item) => item.price.lookup_key.includes('_seat_'));
    return { client, billedSeats };
}

describe('SeatsService with a subscription at the provider', () => {
    const savedKey = process.env.STRIPE_SECRET_KEY;
    let dataSource: DataSource;

    beforeAll(async () => {
        process.env.STRIPE_SECRET_KEY = 'sk_test_x';
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [CacheEntry],
            synchronize: true,
        });
        await dataSource.initialize();
    });

    afterAll(async () => {
        await dataSource.destroy();
        if (savedKey === undefined) delete process.env.STRIPE_SECRET_KEY;
        else process.env.STRIPE_SECRET_KEY = savedKey;
    });

    function setUp() {
        const { client, billedSeats } = subscriptionAtProvider();
        const row = {
            id: 'row-1',
            planCode: 'standard',
            status: SubscriptionStatus.ACTIVE,
            providerSubscriptionId: 'sub_plan',
            providerSeatItemId: null as string | null,
            seats: 0 as number | null,
            plan: PLAN,
        };
        const subscriptions = {
            findActiveByUser: async () => ({ ...row }),
            updateSeats: jest.fn(async (_id: string, data: Partial<typeof row>) => {
                Object.assign(row, data);
            }),
        };
        // One service per press, as two servers would have.
        const server = () =>
            new SeatsService(
                new StripeBillingProvider(() => client as never),
                subscriptions as never,
                { findByCode: async () => PLAN } as never,
                { countDistinctUsersForTenant: async () => 3 } as never,
                { countActiveForTenant: async () => 2 } as never,
                { findById: async () => ({ id: 'owner-1', tenantId: 'tenant-1' }) } as never,
                { findById: async () => ({ ownerUserId: 'owner-1' }) } as never,
                { countByTenantId: async () => 1 } as never,
                new DistributedTaskLockService(dataSource.getRepository(CacheEntry)),
            );
        return { server, subscriptions, billedSeats };
    }

    it('bills the seats once when the answer of the first press got lost before it was stored', async () => {
        const { server, subscriptions, billedSeats } = setUp();
        subscriptions.updateSeats.mockRejectedValueOnce(new Error('connection terminated'));

        await expect(server().setSeats('owner-1', 30)).rejects.toThrow('connection terminated');
        const seats = await server().setSeats('owner-1', 30);

        expect(billedSeats()).toEqual([expect.objectContaining({ quantity: 5 })]);
        expect(seats.purchased).toBe(5);
    });

    it('bills the seats once when a second press arrives while the first is still running', async () => {
        const { server, billedSeats } = setUp();

        const [first, second] = await Promise.all([
            server().setSeats('owner-1', 30),
            server().setSeats('owner-1', 30),
        ]);

        expect(billedSeats()).toEqual([expect.objectContaining({ quantity: 5 })]);
        expect(first.purchased).toBe(5);
        expect(second.purchased).toBe(5);
    });

    it('frees the way for the next change after a refused one', async () => {
        const { server, billedSeats } = setUp();

        await expect(server().setSeats('owner-1', 2)).rejects.toThrow('Cannot set 2 seats');
        await server().setSeats('owner-1', 27);

        expect(billedSeats()).toEqual([expect.objectContaining({ quantity: 2 })]);
    });
});
