import type { UnaryFunction } from 'rxjs';
import { randomUUID } from 'node:crypto';
import type { DataSource, EntityManager } from 'typeorm';
import { DISPLAY_ONLY_CONTEXT } from '@ever-works/contracts';
import type { ChatMessage } from '../result-policy';
import { RetentionJob, type LockedRetention, type RetentionTarget } from './retention.job';

const enabled = { EVER_WORKS_SI_CHAT_ENABLED: 'true' };
const day = 86_400_000;
const now = Date.UTC(2026, 11, 30, 12);
const old = '2026-11-29 12:00:00.000';

/** Reuse the isolated driver fixture, including its real result migration,
 * protected save path and the actual PostgreSQL parent metadata. */
export async function exerciseRetention(
    db: DataSource,
    save: UnaryFunction<ChatMessage, Promise<void>>,
    other: ChatMessage,
) {
    const pg = db.options.type === 'postgres';
    const scope = {
        tenantId: randomUUID(),
        organizationId: randomUUID(),
        userId: randomUUID(),
        conversationId: randomUUID(),
    };
    const item: RetentionTarget = { ...scope, effectiveDays: 30, policyVersion: 'v1' };
    const message = { ...scope, messageId: randomUUID() };
    const { conversationId, tenantId, organizationId, userId } = scope;
    await db.sql`INSERT INTO conversations (id,"tenantId","organizationId","userId","lastMessageAt")
        VALUES (${conversationId},${tenantId},${organizationId},${userId},${old})`;
    const append = (tx: EntityManager, created: string, id = randomUUID()) =>
        tx.sql<unknown>`INSERT INTO conversation_messages
            (id,"conversationId","tenantId","organizationId",content,role,"authorType","createdAt")
            VALUES (${id},${conversationId},${tenantId},${organizationId},${DISPLAY_ONLY_CONTEXT},'assistant','system',${created})`;
    await append(db.manager, old, message.messageId);
    await save(message);

    // Independent inventory. Protected or retired replies are not authoritative.
    await db.query(`CREATE TABLE synthetic_retention (
        id text PRIMARY KEY, tenant text NOT NULL, organization text NOT NULL, member_id text NOT NULL,
        version text NOT NULL, override_days integer, allowed integer NOT NULL)`);
    const locked: LockedRetention = async (tx, target) => {
        expect(tx.queryRunner?.isTransactionActive).toBe(true);
        const policy = tx
            .createQueryBuilder()
            .select([
                'p.version AS version',
                'p.override_days AS override_days',
                'p.allowed AS allowed',
            ])
            .from('synthetic_retention', 'p')
            .where(
                'p.id=:conversationId AND p.tenant=:tenantId AND p.organization=:organizationId AND p.member_id=:userId',
            )
            .setParameters({ ...target });
        if (pg) policy.setLock('pessimistic_write');
        const decision = await policy.getRawOne<{
            version: string;
            override_days: number | null;
            allowed: number;
        }>();
        if (!decision) return null;
        return {
            ...scope,
            surface: 'ever-si-chat',
            policyVersion: decision.version,
            effectiveDays: decision.override_days ?? 365,
            organizationDays: decision.override_days,
            deletionAllowed: decision.allowed === 1,
        };
    };
    function job(lock = locked) {
        const created = RetentionJob.create(db, lock, jest.fn(), enabled, () => now);
        if (!created) throw new Error('Retention disabled');
        return created;
    }
    const expire = () => job().expire(item);
    async function present(kept: boolean) {
        const rows = await db.sql<{ kind: string }[]>`
            SELECT 'parent' AS kind FROM conversations WHERE id=${conversationId}
            UNION ALL SELECT 'message' FROM conversation_messages WHERE "conversationId"=${conversationId}
            UNION ALL SELECT 'result' FROM ever_si_chat_results WHERE conversation_id=${conversationId}`;
        expect(rows.map((row) => row.kind).sort()).toEqual(
            kept ? ['message', 'parent', 'result'] : [],
        );
    }

    expect(await expire()).toBe(false);
    await db.sql`INSERT INTO synthetic_retention VALUES
        (${conversationId},${tenantId},${organizationId},${userId},'v1',NULL,1)`;
    expect(await job().expire({ ...item, effectiveDays: 365 })).toBe(false);
    expect(await expire()).toBe(false);
    await db.query('UPDATE synthetic_retention SET override_days=30,allowed=0');
    expect(await expire()).toBe(false);
    await db.query('UPDATE synthetic_retention SET allowed=1');
    expect(await job().expire({ ...item, policyVersion: 'stale' })).toBe(false);
    for (const key of ['tenantId', 'organizationId', 'userId', 'conversationId']) {
        expect(await job().expire({ ...item, [key]: randomUUID() })).toBe(false);
    }
    await present(true);

    const changeDate = (time: number) =>
        db.sql<unknown>`UPDATE conversations SET "lastMessageAt"=${new Date(time).toISOString().slice(0, 23).replace('T', ' ')}
            WHERE id=${conversationId}`;
    await changeDate(now - 30 * day);
    expect(await expire()).toBe(false);
    await changeDate(now - 30 * day - 1);

    if (pg) {
        // Updating an existing child need not take a key-share lock on the
        // parent. The retention check must also defer to the active editor.
        await db.transaction(async (writer) => {
            await writer.query("UPDATE conversation_messages SET status='sent' WHERE id=$1", [
                message.messageId,
            ]);
            await expect(expire()).rejects.toThrow('Conversation retention unavailable');
        });
    }

    // A concurrent appender can commit the INSERT before touching lastMessageAt.
    const recent = randomUUID();
    const latest = '2026-12-30 11:59:59.999';
    if (pg) {
        await db.transaction(async (writer) => {
            await append(writer, latest, recent);
            await expect(expire()).rejects.toThrow('Conversation retention unavailable');
        });
    } else {
        await append(db.manager, latest, recent);
    }
    expect(await expire()).toBe(false);
    await db.sql`DELETE FROM conversation_messages WHERE id=${recent}`;
    await present(true);

    // A corrupt second coordinate remains after cascade. The transaction
    // must restore the parent, message and sealed answer on post-check failure.
    const reassign = (id: string) =>
        db.sql<unknown>`UPDATE ever_si_chat_results SET conversation_id=${id} WHERE message_id=${other.messageId}`;
    await reassign(scope.conversationId);
    await expect(expire()).rejects.toThrow('Conversation retention unavailable');
    await reassign(other.conversationId);
    await present(true);

    const beforeDelete: LockedRetention = async (tx, target) => {
        const decision = await locked(tx, target);
        if (pg) {
            await expect(
                db.transaction(async (writer) => {
                    await writer.query("SET LOCAL lock_timeout='500ms'");
                    await append(writer, latest);
                }),
            ).rejects.toMatchObject({ code: '55P03' });
        }
        return decision;
    };
    expect(await job(beforeDelete).expire(item)).toBe(true);
    await present(false);
    expect(await expire()).toBe(false);
    await expect(append(db.manager, latest)).rejects.toMatchObject({
        code: pg ? '23503' : 'SQLITE_CONSTRAINT_FOREIGNKEY',
    });
    expect(await db.query('SELECT notice FROM ever_si_chat_results')).toEqual([
        { notice: 'access' },
    ]);
}
