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
 * Driver-agnostic unique-violation detection: PostgreSQL exposes code `23505`, SQLite surfaces
 * `UNIQUE constraint failed` and MySQL/MariaDB `Duplicate entry` — the same detection
 * `AppBuildPreparationRepository.isUniqueViolation` uses.
 */
function isUniqueViolation(error: unknown): boolean {
    const err = error as { code?: string; message?: string; driverError?: { code?: string } };
    if (err?.code === '23505' || err?.driverError?.code === '23505') {
        return true;
    }
    const message = String(err?.message ?? '');
    return (
        message.includes('UNIQUE constraint failed') ||
        message.includes('duplicate key') ||
        message.includes('Duplicate entry')
    );
}

/**
 * Apply one snapshot to an existing mirror row. A module function, not a method: the class's own
 * surface is pinned by its spec to the owner-scoped reads plus `mirror`.
 */
async function updateMirrorRow(
    repository: Repository<Invoice>,
    existing: Invoice,
    next: Partial<Invoice> & Pick<Invoice, 'status' | 'amountPaidCents'>,
): Promise<Invoice> {
    // Provider webhooks are at-least-once and may arrive out of
    // order. Once an invoice is paid, an older draft/open snapshot
    // must not reopen it or zero the collected amount. A later
    // refund remains a valid forward transition and is preserved.
    if (
        existing.status === InvoiceStatus.PAID &&
        (next.status === InvoiceStatus.DRAFT || next.status === InvoiceStatus.OPEN)
    ) {
        next.status = InvoiceStatus.PAID;
        next.amountPaidCents = Math.max(existing.amountPaidCents ?? 0, next.amountPaidCents);
    }
    await repository.update({ id: existing.id }, next);
    return (await repository.findOne({ where: { id: existing.id } })) ?? existing;
}
