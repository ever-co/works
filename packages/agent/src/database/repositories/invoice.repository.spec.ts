import { InvoiceRepository } from './invoice.repository';
import { InvoiceStatus } from '@src/entities/invoice.entity';

/**
 * The invoice mirror is written only by the signature-verified webhook
 * and read only through an owner filter. These specs pin both halves:
 * re-delivery UPDATES (never duplicates), and no read path can reach
 * another account's rows.
 */

function makeHarness(options: { existing?: any; rows?: any[]; total?: number } = {}) {
    const repo: any = {
        findOne: jest.fn().mockResolvedValue(options.existing ?? null),
        create: jest.fn((value: any) => value),
        save: jest.fn(async (value: any) => ({ id: 'inv-1', ...value })),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
        findAndCount: jest.fn().mockResolvedValue([options.rows ?? [], options.total ?? 0]),
    };
    return { repository: new InvoiceRepository(repo), repo };
}

const WRITE = {
    userId: 'u1',
    provider: 'stripe',
    providerInvoiceId: 'in_1',
    status: InvoiceStatus.PAID,
    subtotalCents: 5000,
    totalCents: 5000,
    currency: 'usd',
};

describe('InvoiceRepository', () => {
    it('inserts a new invoice on first delivery', async () => {
        const { repository, repo } = makeHarness();

        const invoice = await repository.mirror(WRITE);

        expect(repo.save).toHaveBeenCalled();
        expect(invoice).toEqual(
            expect.objectContaining({ providerInvoiceId: 'in_1', totalCents: 5000 }),
        );
    });

    it('UPDATES on re-delivery instead of inserting a duplicate', async () => {
        const existing = { id: 'inv-1', providerInvoiceId: 'in_1', status: InvoiceStatus.PAID };
        const { repository, repo } = makeHarness({ existing });
        repo.findOne.mockResolvedValue(existing);

        await repository.mirror({ ...WRITE, status: InvoiceStatus.REFUNDED });

        expect(repo.save).not.toHaveBeenCalled();
        expect(repo.update).toHaveBeenCalledWith(
            { id: 'inv-1', status: InvoiceStatus.PAID },
            expect.objectContaining({ status: InvoiceStatus.REFUNDED }),
        );
    });

    describe('never regresses a status (Stripe: draft → open → paid | void | uncollectible)', () => {
        const row = (status: InvoiceStatus, amountPaidCents = 0) => ({
            id: 'inv-1',
            provider: 'stripe',
            providerInvoiceId: 'in_1',
            status,
            amountPaidCents,
        });

        it.each([
            [InvoiceStatus.PAID, InvoiceStatus.DRAFT],
            [InvoiceStatus.PAID, InvoiceStatus.OPEN],
            [InvoiceStatus.PAID, InvoiceStatus.UNCOLLECTIBLE],
            [InvoiceStatus.PAID, InvoiceStatus.VOID],
            [InvoiceStatus.VOID, InvoiceStatus.OPEN],
            [InvoiceStatus.VOID, InvoiceStatus.PAID],
            [InvoiceStatus.REFUNDED, InvoiceStatus.PAID],
            [InvoiceStatus.UNCOLLECTIBLE, InvoiceStatus.OPEN],
        ])('keeps a %s row when a late %s snapshot arrives', async (current, late) => {
            const existing = row(current, 5000);
            const { repository, repo } = makeHarness({ existing });

            const result = await repository.mirror({ ...WRITE, status: late, amountPaidCents: 0 });

            expect(repo.update).not.toHaveBeenCalled();
            expect(result).toBe(existing);
        });

        it('keeps the stored totals, number, URLs and lines when an older snapshot arrives late', async () => {
            const existing = {
                ...row(InvoiceStatus.PAID, 6000),
                number: 'EW-0042',
                subtotalCents: 5000,
                totalCents: 6000,
                hostedUrl: 'https://invoice.stripe.com/i/paid',
                pdfUrl: 'https://pay.stripe.com/invoice/paid/pdf',
                lineItems: [{ description: 'Credit pack', quantity: 1, amountCents: 5000 }],
            };
            const { repository, repo } = makeHarness({ existing });

            // An earlier `invoice.updated` (still a draft, before tax was computed) arrives last.
            const result = await repository.mirror({
                ...WRITE,
                status: InvoiceStatus.DRAFT,
                number: null,
                subtotalCents: 4000,
                totalCents: 4000,
                amountPaidCents: 0,
                hostedUrl: null,
                pdfUrl: null,
                lineItems: [],
            });

            expect(repo.update).not.toHaveBeenCalled();
            expect(repo.save).not.toHaveBeenCalled();
            expect(result).toEqual(existing);
        });

        it.each([
            [InvoiceStatus.DRAFT, InvoiceStatus.OPEN],
            [InvoiceStatus.OPEN, InvoiceStatus.PAID],
            [InvoiceStatus.OPEN, InvoiceStatus.VOID],
            [InvoiceStatus.UNCOLLECTIBLE, InvoiceStatus.PAID],
            [InvoiceStatus.UNCOLLECTIBLE, InvoiceStatus.VOID],
            [InvoiceStatus.PAID, InvoiceStatus.REFUNDED],
        ])('moves a %s row forward to %s', async (current, next) => {
            const { repository, repo } = makeHarness({ existing: row(current) });

            await repository.mirror({ ...WRITE, status: next, amountPaidCents: 5000 });

            expect(repo.update).toHaveBeenCalledWith(
                { id: 'inv-1', status: current },
                expect.objectContaining({ status: next, amountPaidCents: 5000 }),
            );
        });
    });

    describe('a concurrent delivery changing the row between read and write', () => {
        const openRow = {
            id: 'inv-1',
            provider: 'stripe',
            providerInvoiceId: 'in_1',
            status: InvoiceStatus.OPEN,
            amountPaidCents: 0,
        };
        const paidRow = { ...openRow, status: InvoiceStatus.PAID, amountPaidCents: 5000 };

        it('re-reads and decides again, so a late OPEN never overwrites a PAID written meanwhile', async () => {
            const { repository, repo } = makeHarness();
            // Read OPEN; `invoice.paid` commits PAID before our write; the re-read sees PAID.
            repo.findOne.mockResolvedValueOnce(openRow).mockResolvedValueOnce(paidRow);
            repo.update.mockResolvedValueOnce({ affected: 0 });

            const result = await repository.mirror({
                ...WRITE,
                status: InvoiceStatus.OPEN,
                amountPaidCents: 0,
            });

            // The one write was conditional on OPEN and matched nothing; the older snapshot is
            // then dropped against the PAID row instead of being written a second time.
            expect(repo.update).toHaveBeenCalledTimes(1);
            expect(repo.update).toHaveBeenCalledWith(
                { id: 'inv-1', status: InvoiceStatus.OPEN },
                expect.objectContaining({ status: InvoiceStatus.OPEN }),
            );
            expect(result).toBe(paidRow);
        });

        it('fails the delivery (provider redelivers) when the row keeps changing', async () => {
            const { repository, repo } = makeHarness({ existing: openRow });
            repo.update.mockResolvedValue({ affected: 0 });

            await expect(repository.mirror(WRITE)).rejects.toThrow(/changed under 3/);
            expect(repo.update).toHaveBeenCalledTimes(3);
        });

        it('treats a driver that does not report `affected` as applied', async () => {
            const { repository, repo } = makeHarness({ existing: openRow });
            repo.update.mockResolvedValueOnce({});

            await repository.mirror(WRITE);

            expect(repo.update).toHaveBeenCalledTimes(1);
        });
    });

    describe('two deliveries racing to insert the same new invoice', () => {
        // An automatic top-up emits `invoice.finalized` and `invoice.paid` about a second apart.
        const paidRow = {
            id: 'inv-1',
            provider: 'stripe',
            providerInvoiceId: 'in_1',
            status: InvoiceStatus.PAID,
            amountPaidCents: 5000,
        };

        it.each([
            ['PostgreSQL', Object.assign(new Error('insert failed'), { code: '23505' })],
            [
                'PostgreSQL (driverError)',
                Object.assign(new Error('insert failed'), { driverError: { code: '23505' } }),
            ],
            ['SQLite', new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed: invoices.provider')],
            [
                // The exact shape a real sql.js insert produced through TypeORM.
                'SQLite (sql.js / better-sqlite3)',
                Object.assign(
                    new Error(
                        'UNIQUE constraint failed: invoices.provider, invoices.providerInvoiceId',
                    ),
                    {
                        code: 'SQLITE_CONSTRAINT_UNIQUE',
                        driverError: { code: 'SQLITE_CONSTRAINT_UNIQUE' },
                    },
                ),
            ],
            ['MySQL', new Error("ER_DUP_ENTRY: Duplicate entry 'stripe-in_1'")],
            [
                'MySQL (localized message, code only)',
                Object.assign(new Error('Entrée dupliquée'), { code: 'ER_DUP_ENTRY' }),
            ],
        ])(
            'the older loser of a %s unique violation leaves the newer winner row untouched',
            async (_driver, violation) => {
                const { repository, repo } = makeHarness();
                // 1st findOne: nothing yet; the insert loses the race; 2nd: the winner's row.
                repo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(paidRow);
                repo.save.mockRejectedValueOnce(violation);

                const result = await repository.mirror({
                    ...WRITE,
                    status: InvoiceStatus.OPEN,
                    amountPaidCents: 0,
                });

                expect(repo.update).not.toHaveBeenCalled();
                expect(result).toBe(paidRow);
                // The production order: pre-insert lookup, one losing insert, post-violation re-read.
                const key = { where: { provider: 'stripe', providerInvoiceId: 'in_1' } };
                expect(repo.findOne.mock.calls).toEqual([[key], [key]]);
                expect(repo.save).toHaveBeenCalledTimes(1);
            },
        );

        it('the newer loser of the race moves the winner row forward (compare-and-set)', async () => {
            const openWinner = { ...paidRow, status: InvoiceStatus.OPEN, amountPaidCents: 0 };
            const { repository, repo } = makeHarness();
            repo.findOne
                .mockResolvedValueOnce(null)
                .mockResolvedValueOnce(openWinner)
                .mockResolvedValueOnce(paidRow);
            repo.save.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }));

            const result = await repository.mirror({ ...WRITE, amountPaidCents: 5000 });

            expect(repo.update).toHaveBeenCalledWith(
                { id: 'inv-1', status: InvoiceStatus.OPEN },
                expect.objectContaining({ status: InvoiceStatus.PAID, amountPaidCents: 5000 }),
            );
            expect(result).toBe(paidRow);
            // The production order: pre-insert lookup, post-violation re-read, read-back.
            const key = { where: { provider: 'stripe', providerInvoiceId: 'in_1' } };
            expect(repo.findOne.mock.calls).toEqual([[key], [key], [{ where: { id: 'inv-1' } }]]);
        });

        it.each([
            ['a lost connection', new Error('connection terminated')],
            [
                'a NOT NULL violation (generic SQLITE_CONSTRAINT)',
                Object.assign(new Error('NOT NULL constraint failed: invoices.currency'), {
                    code: 'SQLITE_CONSTRAINT',
                }),
            ],
            [
                'a PostgreSQL NOT NULL violation',
                Object.assign(new Error('null value in column "currency"'), { code: '23502' }),
            ],
        ])('rethrows %s instead of treating it as a race', async (_label, failure) => {
            const { repository, repo } = makeHarness();
            // A row exists by the time of a re-read, so a false positive WOULD update it.
            repo.findOne.mockResolvedValueOnce(null).mockResolvedValue(paidRow);
            repo.save.mockRejectedValueOnce(failure);

            await expect(repository.mirror(WRITE)).rejects.toBe(failure);
            expect(repo.update).not.toHaveBeenCalled();
        });

        it('rethrows the violation when the winning row cannot be read back', async () => {
            const { repository, repo } = makeHarness();
            const violation = Object.assign(new Error('insert failed'), { code: '23505' });
            repo.save.mockRejectedValueOnce(violation);

            await expect(repository.mirror(WRITE)).rejects.toBe(violation);
        });
    });

    it('returns what it wrote (status populated) when the row cannot be read back', async () => {
        const existing = {
            id: 'inv-1',
            provider: 'stripe',
            providerInvoiceId: 'in_1',
            status: InvoiceStatus.OPEN,
        };
        const { repository, repo } = makeHarness();
        repo.findOne.mockResolvedValueOnce(existing).mockResolvedValueOnce(null);

        const result = await repository.mirror(WRITE);

        expect(result.status).toBe(InvoiceStatus.PAID);
        expect(result.totalCents).toBe(5000);
    });

    it('keys the upsert on (provider, providerInvoiceId)', async () => {
        const { repository, repo } = makeHarness();

        await repository.mirror(WRITE);

        expect(repo.findOne).toHaveBeenCalledWith({
            where: { provider: 'stripe', providerInvoiceId: 'in_1' },
        });
    });

    it('defaults optional columns rather than writing undefined', async () => {
        const { repository, repo } = makeHarness();

        await repository.mirror(WRITE);

        const saved = repo.save.mock.calls[0][0];
        expect(saved.amountPaidCents).toBe(0);
        expect(saved.number).toBeNull();
        expect(saved.lineItems).toBeNull();
        expect(saved.organizationId).toBeNull();
    });

    it('scopes the list to the owner, newest-first', async () => {
        const { repository, repo } = makeHarness({ rows: [{ id: 'inv-1' }], total: 1 });

        const page = await repository.findForUser('u1', { skip: 10, take: 5 });

        expect(repo.findAndCount).toHaveBeenCalledWith({
            where: { userId: 'u1' },
            order: { issuedAt: 'DESC', createdAt: 'DESC' },
            skip: 10,
            take: 5,
        });
        expect(page).toEqual({ invoices: [{ id: 'inv-1' }], total: 1 });
    });

    it('scopes the single read to the owner too — no unfiltered find-by-id exists', async () => {
        const { repository, repo } = makeHarness();

        await repository.findOneForUser('u1', 'inv-1');

        expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'inv-1', userId: 'u1' } });
        // Guard against a future "convenience" lookup that skips the owner.
        expect(Object.getOwnPropertyNames(InvoiceRepository.prototype)).toEqual([
            'constructor',
            'mirror',
            'findForUser',
            'findOneForUser',
        ]);
    });
});
