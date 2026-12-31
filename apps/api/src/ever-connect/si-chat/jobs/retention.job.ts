import type { DataSource, EntityManager } from 'typeorm';
import { identifier, type ChatMember } from '../result-policy';

/** A private work item, never a request body or a deletion decision. */
export interface RetentionTarget extends ChatMember {
    conversationId: string;
    policyVersion: string;
    effectiveDays: number;
}

/** Only a host that owns the SI chat inventory and policy can supply this
 * decision. Lock both and all applicable deletion restrictions until commit.
 * null means absent or uncertain. A result or placeholder is not proof. */
export interface RetentionDecision extends RetentionTarget {
    surface: 'ever-si-chat';
    deletionAllowed: boolean;
    organizationDays: number | null;
}

export type LockedRetention = (
    transaction: EntityManager,
    target: Readonly<RetentionTarget>,
) => Promise<Readonly<RetentionDecision> | null>;

const operatorKey = 'EVER_WORKS_SI_CHAT_RETENTION_D';
const dayMs = 86_400_000;
const fields = ['tenantId', 'organizationId', 'userId', 'conversationId'] as const;
const binding = [...fields, 'policyVersion', 'effectiveDays'] as const;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

function values(value: object, keys: readonly string[]) {
    return (
        !!value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        keys.every((key) => {
            const field = Object.getOwnPropertyDescriptor(value, key);
            return field?.enumerable && Object.hasOwn(field, 'value');
        })
    );
}

function authorized(
    item: RetentionTarget,
    proof: Readonly<RetentionDecision> | null,
    days: number,
) {
    if (
        !proof ||
        !values(proof, [...binding, 'surface', 'deletionAllowed', 'organizationDays']) ||
        proof.surface !== 'ever-si-chat' ||
        proof.deletionAllowed !== true ||
        !binding.every((key) => item[key] === proof[key])
    )
        return false;
    const shorter = proof.organizationDays;
    return shorter === null
        ? item.effectiveDays === days
        : Number.isSafeInteger(shorter) &&
              shorter > 0 &&
              shorter < days &&
              item.effectiveDays === shorter;
}

function unavailable() {
    return new Error('Conversation retention unavailable');
}

/** No discovery, timer, route or default permission source. The verified
 * host must serialize other SQLite writers and coordinate policy locks. */
export class RetentionJob {
    private constructor(
        private readonly db: DataSource,
        private readonly lock: LockedRetention,
        private readonly days: number,
        private readonly clock: () => number,
    ) {}

    static create(
        db: DataSource,
        lock: LockedRetention,
        warn: (key: string) => void,
        env: Pick<NodeJS.ProcessEnv, string> = process.env,
        clock: () => number = Date.now,
    ) {
        if (env.EVER_WORKS_SI_CHAT_ENABLED !== 'true' || typeof lock !== 'function') return;
        const raw = env[operatorKey] ?? '365';
        if (typeof raw !== 'string' || !/^[1-9][0-9]{0,2}$/.test(raw) || +raw > 730) {
            warn(operatorKey);
            return;
        }
        if (db.options.type !== 'postgres' && db.options.type !== 'better-sqlite3') return;
        return new RetentionJob(db, lock, +raw, clock);
    }

    /** true only after a committed cascade. A denial, mismatch, new message
     * or unknown age preserves the whole thread. Retry transaction failures
     * from fresh inventory and policy, never with inferred authority. */
    async expire(input: Readonly<RetentionTarget>): Promise<boolean> {
        try {
            if (!values(input, binding)) return false;
            const {
                tenantId,
                organizationId,
                userId,
                conversationId,
                policyVersion,
                effectiveDays,
            } = input;
            const item = Object.freeze({
                tenantId,
                organizationId,
                userId,
                conversationId,
                policyVersion,
                effectiveDays,
            });
            if (
                !fields.every((key) => typeof item[key] === 'string' && uuid.test(item[key])) ||
                !identifier(policyVersion) ||
                !Number.isSafeInteger(effectiveDays) ||
                effectiveDays < 1 ||
                effectiveDays > this.days
            )
                return false;
            const start = this.clock();
            if (!Number.isSafeInteger(start) || start < effectiveDays * dayMs) return false;
            const cutoff = new Date(start - effectiveDays * dayMs)
                .toISOString()
                .slice(0, 23)
                .replace('T', ' ');
            return await this.db.transaction(async (tx) => {
                if (!(await this.lockParent(tx, item))) return false;
                const proof = await this.lock(tx, item);
                if (!authorized(item, proof, this.days)) return false;
                await this.lockChildren(tx, item);
                const now = this.clock();
                if (!Number.isSafeInteger(now) || now < start) return false;
                return this.removeExpired(tx, item, cutoff);
            });
        } catch {
            // Neither policy errors nor SQL diagnostics may escape to the caller.
            throw unavailable();
        }
    }

    private async lockParent(tx: EntityManager, item: RetentionTarget) {
        const q = tx
            .createQueryBuilder()
            .select('c.id', 'id')
            .from('conversations', 'c')
            .where('c.id = :conversationId AND c."tenantId" = :tenantId')
            .andWhere('c."organizationId" = :organizationId AND c."userId" = :userId')
            .setParameters({ ...item });
        // A PostgreSQL append holds a key-share lock via its parent FK. Defer
        // on contention and check again in a new transaction after it commits.
        if (this.db.options.type === 'postgres')
            q.setLock('pessimistic_write').setOnLocked('nowait');
        return !!(await q.getRawOne());
    }

    private async lockChildren(tx: EntityManager, item: RetentionTarget) {
        if (this.db.options.type !== 'postgres') return;
        // The parent FK serializes appends but does not freeze edits to existing
        // children. Lock those too before evaluating the DELETE predicates.
        // Count only, never materialize message bodies or protected results.
        const params = [item.conversationId];
        await tx.query(
            `SELECT count(*) FROM (SELECT 1 FROM conversation_messages
            WHERE "conversationId"=$1 FOR UPDATE NOWAIT) AS messages`,
            params,
        );
        await tx.query(
            `SELECT count(*) FROM (SELECT 1 FROM conversation_participants
            WHERE "conversationId"=$1 FOR UPDATE NOWAIT) AS participants`,
            params,
        );
        await tx.query(
            `SELECT count(*) FROM (SELECT 1 FROM ever_si_chat_results r
            JOIN conversation_messages m ON m.id=r.message_id
            WHERE m."conversationId"=$1 FOR UPDATE OF r NOWAIT) AS results`,
            params,
        );
    }

    private old(column: string) {
        if (this.db.options.type === 'postgres')
            return `isfinite(${column}) AND ${column} < :cutoff`;
        // TypeORM persists UTC text. Reject null, malformed and normalized
        // invalid calendar values instead of comparing arbitrary text to a date.
        const utc = `strftime('%Y-%m-%d %H:%M:%f', ${column}, '+0 days')`;
        return `(${utc} = ${column} OR ${utc} = ${column} || '.000') AND ${utc} < :cutoff`;
    }

    private async removeExpired(tx: EntityManager, item: RetentionTarget, cutoff: string) {
        // Retention is relative to the most recent *message*. Append can
        // commit its INSERT before it updates the parent's lastMessageAt.
        const result = await tx
            .createQueryBuilder()
            .delete()
            .from('conversations')
            .where('id = :conversationId AND "tenantId" = :tenantId')
            .andWhere('"organizationId" = :organizationId AND "userId" = :userId')
            .andWhere(
                `kind = 'direct' AND "agentId" IS NULL AND "contextType" IS NULL AND "contextId" IS NULL`,
            )
            .andWhere(this.old('"lastMessageAt"'))
            .andWhere(
                `EXISTS (SELECT 1 FROM conversation_messages m WHERE m."conversationId" = :conversationId)`,
            )
            .andWhere(
                `NOT EXISTS (SELECT 1 FROM conversation_messages m
                LEFT JOIN ever_si_chat_results r ON r.message_id=m.id
                WHERE m."conversationId" = :conversationId AND NOT COALESCE((
                    m."tenantId"=:tenantId AND m."organizationId"=:organizationId AND m.status='sent'
                    AND ((m."authorType"='system' AND m."authorId" IS NULL)
                         OR (m."authorType"='user' AND m."authorId"=:userId))
                    AND (${this.old('m."createdAt"')})
                    AND (r.message_id IS NULL OR (r.tenant_id=:resultTenant AND r.organization_id=:resultOrganization
                        AND r.user_id=:resultUser AND r.conversation_id=:resultConversation))
                ), false))`,
            )
            .andWhere(
                `NOT EXISTS (SELECT 1 FROM conversation_participants p
                WHERE p."conversationId" = :conversationId AND NOT COALESCE((
                    p."participantType" = 'user' AND p."participantId"=:userId AND p."leftAt" IS NULL
                    AND p."tenantId" = :tenantId AND p."organizationId" = :organizationId
                ), false))`,
            )
            .setParameters({
                ...item,
                cutoff,
                resultTenant: item.tenantId,
                resultOrganization: item.organizationId,
                resultUser: item.userId,
                resultConversation: item.conversationId,
            })
            .execute();
        if (result.affected === 0) return false;
        if (result.affected !== 1) throw unavailable();
        // Missing or disabled cascade, or an inconsistent result key, must
        // roll the parent deletion back, even on an otherwise empty thread.
        for (const [table, column] of [
            ['conversation_messages', '"conversationId"'],
            ['conversation_participants', '"conversationId"'],
            ['ever_si_chat_results', 'conversation_id'],
        ]) {
            const remaining = await tx
                .createQueryBuilder()
                .select('1', 'present')
                .from(table, 's')
                .where(`s.${column} = :id`, { id: item.conversationId })
                .limit(1)
                .getRawOne();
            if (remaining) throw unavailable();
        }
        return true;
    }
}
