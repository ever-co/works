import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Invoice, InvoiceLineItem, InvoiceStatus } from '@src/entities/invoice.entity';

/**
 * One provider invoice/receipt, as read from a signature-verified event.
 * Amounts NEVER come from a client — see `BillingService.handleWebhook`.
 */
export interface InvoiceMirrorWrite {
    userId: string;
    organizationId?: string | null;
    tenantId?: string | null;
    provider: string;
    providerInvoiceId: string;
    number?: string | null;
    status: InvoiceStatus;
    periodStart?: Date | null;
    periodEnd?: Date | null;
    subtotalCents: number;
    totalCents: number;
    amountPaidCents?: number;
    currency: string;
    hostedUrl?: string | null;
    pdfUrl?: string | null;
    lineItems?: InvoiceLineItem[] | null;
    issuedAt?: Date | null;
}

export interface InvoiceListQuery {
    skip: number;
    take: number;
}

/**
 * Invoice mirror (billing PRD §5.3(4)). Writes happen only on the webhook
 * path; every read is owner-scoped by `userId` — there is deliberately no
 * "find by id" that skips the owner filter.
 */
@Injectable()
export class InvoiceRepository {
    constructor(
        @InjectRepository(Invoice)
        private readonly repository: Repository<Invoice>,
    ) {}

    /** Insert-or-update keyed on (provider, providerInvoiceId). */
    async mirror(write: InvoiceMirrorWrite): Promise<Invoice> {
        const existing = await this.repository.findOne({
            where: { provider: write.provider, providerInvoiceId: write.providerInvoiceId },
        });

        const values = {
            userId: write.userId,
            organizationId: write.organizationId ?? null,
            tenantId: write.tenantId ?? null,
            provider: write.provider,
            providerInvoiceId: write.providerInvoiceId,
            number: write.number ?? null,
            status: write.status,
            periodStart: write.periodStart ?? null,
            periodEnd: write.periodEnd ?? null,
            subtotalCents: write.subtotalCents,
            totalCents: write.totalCents,
            amountPaidCents: write.amountPaidCents ?? 0,
            currency: write.currency,
            hostedUrl: write.hostedUrl ?? null,
            pdfUrl: write.pdfUrl ?? null,
            lineItems: write.lineItems ?? null,
            issuedAt: write.issuedAt ?? null,
        };

        if (existing) {
            return updateMirrorRow(this.repository, existing, values);
        }
        try {
            return await this.repository.save(this.repository.create(values));
        } catch (error) {
            // Two deliveries for the same NEW invoice can race here: an automatic top-up emits
            // `invoice.finalized` and `invoice.paid` about a second apart. The unique index
            // (`idx_invoices_provider_ref`) lets only one insert win; the loser applies its snapshot
            // as an update, through the same never-regress rule, instead of failing the delivery.
            if (!isUniqueViolation(error)) throw error;
            const raced = await this.repository.findOne({
                where: { provider: write.provider, providerInvoiceId: write.providerInvoiceId },
            });
            if (!raced) throw error;
            return updateMirrorRow(this.repository, raced, values);
        }
    }

    /** Owner-scoped, newest-first. */
    async findForUser(
        userId: string,
        query: InvoiceListQuery,
    ): Promise<{ invoices: Invoice[]; total: number }> {
        const [invoices, total] = await this.repository.findAndCount({
            where: { userId },
            order: { issuedAt: 'DESC', createdAt: 'DESC' },
            skip: query.skip,
            take: query.take,
        });
        return { invoices, total };
    }

    /** Owner-scoped single read — the userId filter is not optional. */
    findOneForUser(userId: string, id: string): Promise<Invoice | null> {
        return this.repository.findOne({ where: { id, userId } });
    }
}

/**
 * Driver-agnostic unique-violation detection. The locale-independent driver codes come first
 * (TypeORM's `QueryFailedError` copies them from `driverError`): PostgreSQL `23505`,
 * better-sqlite3/sql.js `SQLITE_CONSTRAINT_UNIQUE`, MySQL/MariaDB `ER_DUP_ENTRY`. The message
 * fallbacks are the ones `AppBuildPreparationRepository.isUniqueViolation` uses (node-sqlite3 only
 * reports the generic `SQLITE_CONSTRAINT`). A false positive cannot turn a failed insert into a
 * silent update: `mirror` rethrows unless a row with this exact key exists.
 */
function isUniqueViolation(error: unknown): boolean {
    const err = error as { code?: string; message?: string; driverError?: { code?: string } };
    const codes = [err?.code, err?.driverError?.code];
    if (codes.some((code) => UNIQUE_VIOLATION_CODES.has(String(code)))) {
        return true;
    }
    const message = String(err?.message ?? '');
    return (
        message.includes('UNIQUE constraint failed') ||
        message.includes('duplicate key') ||
        message.includes('Duplicate entry')
    );
}

const UNIQUE_VIOLATION_CODES = new Set(['23505', 'SQLITE_CONSTRAINT_UNIQUE', 'ER_DUP_ENTRY']);

/**
 * How far along its lifecycle an invoice is. Stripe moves an invoice draft → open → paid | void |
 * uncollectible, and uncollectible → paid | void; paid and void are final. `refunded` is the
 * platform's own state after paid. A snapshot never moves a row to a lower rank. Keep in step with
 * billing spec FR-21 (`docs/specs/features/billing/spec.md`); the `Record` type already refuses to
 * compile when a new `InvoiceStatus` has no rank.
 */
const STATUS_RANK: Record<InvoiceStatus, number> = {
    [InvoiceStatus.DRAFT]: 0,
    [InvoiceStatus.OPEN]: 1,
    [InvoiceStatus.UNCOLLECTIBLE]: 2,
    [InvoiceStatus.PAID]: 3,
    [InvoiceStatus.VOID]: 3,
    [InvoiceStatus.REFUNDED]: 4,
};

/** Final states: only a higher rank (paid → refunded) may replace them. */
const FINAL_STATUSES = new Set<InvoiceStatus>([
    InvoiceStatus.PAID,
    InvoiceStatus.VOID,
    InvoiceStatus.REFUNDED,
]);

/** True when `current` must be kept: the incoming snapshot is older than the row. */
function statusOutranks(current: InvoiceStatus, incoming: InvoiceStatus): boolean {
    const currentRank = STATUS_RANK[current] ?? -1;
    const incomingRank = STATUS_RANK[incoming] ?? -1;
    if (incomingRank !== currentRank) return currentRank > incomingRank;
    return current !== incoming && FINAL_STATUSES.has(current);
}

/** Compare-and-set attempts before the delivery fails (and the provider redelivers it). */
const MIRROR_UPDATE_ATTEMPTS = 3;

/**
 * Apply one snapshot to an existing mirror row. A module function, not a method: the class's own
 * surface is pinned by its spec to the owner-scoped reads plus `mirror`.
 *
 * Provider webhooks are at-least-once and may arrive out of order, and two deliveries for the same
 * invoice can run at once. A snapshot whose status ranks below the row's is OLDER in every field (a
 * draft has no number, URLs or final totals; a paid or void invoice no longer changes), so it is
 * dropped whole and the row is left exactly as it is. Otherwise the snapshot is written, but only
 * while the row still has the status this decision was made against (compare-and-set). If a
 * concurrent delivery moved the row first, re-read it and decide again. Ranks only ever rise, so
 * a decision to drop can never be overtaken.
 */
async function updateMirrorRow(
    repository: Repository<Invoice>,
    existing: Invoice,
    values: Partial<Invoice> & Pick<Invoice, 'status'>,
): Promise<Invoice> {
    let current = existing;
    for (let attempt = 1; ; attempt++) {
        if (statusOutranks(current.status, values.status)) {
            // An older snapshot: its status, totals, number, URLs and lines are all older too.
            return current;
        }
        const result = await repository.update({ id: current.id, status: current.status }, values);
        // `affected` is undefined only on a driver that does not report it: treat that as applied.
        if (result.affected !== 0) {
            return (
                (await repository.findOne({ where: { id: current.id } })) ?? {
                    ...current,
                    ...values,
                }
            );
        }
        const moved = await repository.findOne({ where: { id: current.id } });
        if (!moved || attempt >= MIRROR_UPDATE_ATTEMPTS) {
            throw new Error(
                `Invoice mirror ${current.id}: the row changed under ${attempt} concurrent update(s)`,
            );
        }
        current = moved;
    }
}
