import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { RetentionJob, type RetentionDecision, type LockedRetention } from './retention.job';

const enabled = { EVER_WORKS_SI_CHAT_ENABLED: 'true' };
const key = 'EVER_WORKS_SI_CHAT_RETENTION_D';
const item = {
    tenantId: randomUUID(),
    organizationId: randomUUID(),
    userId: randomUUID(),
    conversationId: randomUUID(),
    policyVersion: 'v1',
    effectiveDays: 1,
};
const approved: RetentionDecision = {
    ...item,
    surface: 'ever-si-chat',
    organizationDays: 1,
    deletionAllowed: true,
};
const db = new DataSource({ type: 'better-sqlite3', database: ':memory:' });
const now = Date.UTC(2026, 11, 30, 12);
const old = '2025-01-01 10:00:00.000';

it('requires an exact opt-in and warns with just the operator key for invalid bounds', () => {
    const lock = jest.fn();
    const warning = jest.fn();
    for (const value of [undefined, 'TRUE', 'yes', '0', ' true', 'true ']) {
        expect(
            RetentionJob.create(db, lock, warning, { EVER_WORKS_SI_CHAT_ENABLED: value }),
        ).toBeUndefined();
    }
    for (const value of ['1', '365', '730']) {
        expect(RetentionJob.create(db, lock, warning, { ...enabled, [key]: value })).toBeInstanceOf(
            RetentionJob,
        );
    }
    expect(warning).not.toHaveBeenCalled();
    for (const value of ['0', '00', '01', '-1', ' 1', '1.5', '1e2', '731', '', 'invalid-secret']) {
        warning.mockClear();
        expect(
            RetentionJob.create(db, lock, warning, { ...enabled, [key]: value }),
        ).toBeUndefined();
        expect(warning.mock.calls).toEqual([[key]]);
    }
    expect(lock).not.toHaveBeenCalled();
});

describe('single verified retention candidate', () => {
    beforeEach(async () => {
        await db.initialize();
        await db.query(
            'CREATE TABLE conversations (id text PRIMARY KEY, tenantId text, organizationId text, userId text, kind text, agentId text, contextType text, contextId text, lastMessageAt text)',
        );
        await db.query(
            'CREATE TABLE conversation_messages (id text PRIMARY KEY, conversationId text REFERENCES conversations(id) ON DELETE CASCADE, tenantId text, organizationId text, status text, createdAt text, authorType text, authorId text)',
        );
        await db.query(
            'CREATE TABLE conversation_participants (conversationId text REFERENCES conversations(id) ON DELETE CASCADE, tenantId text, organizationId text, participantId text, participantType text, leftAt text)',
        );
        await db.query(
            'CREATE TABLE ever_si_chat_results (message_id text PRIMARY KEY REFERENCES conversation_messages(id) ON DELETE CASCADE, conversation_id text, tenant_id text, organization_id text, user_id text)',
        );
        const coords = [item.conversationId, item.tenantId, item.organizationId, item.userId];
        await db.query("INSERT INTO conversations VALUES (?,?,?,?,'direct',null,null,null,?)", [
            ...coords,
            old,
        ]);
        await db.query(
            "INSERT INTO conversation_messages VALUES ('message',?,?,?,'sent',?,'system',NULL)",
            [...coords.slice(0, 3), old],
        );
        await db.query("INSERT INTO ever_si_chat_results VALUES ('message',?,?,?,?)", coords);
    });
    afterEach(async () => {
        await db.destroy();
    });

    function run(lock: LockedRetention, clock = () => now, raw = '365') {
        const job = RetentionJob.create(db, lock, jest.fn(), { ...enabled, [key]: raw }, clock);
        if (!job) throw Error('disabled fixture');
        return job;
    }

    it('never infers deletion authority from a protected reply or an ambiguous policy', async () => {
        for (const change of [
            { deletionAllowed: false },
            { deletionAllowed: undefined },
            { surface: 'ordinary' },
            { tenantId: randomUUID() },
            { organizationId: randomUUID() },
            { userId: randomUUID() },
            { conversationId: randomUUID() },
            { policyVersion: 'v2' },
            { effectiveDays: 30 },
            { organizationDays: undefined },
            { organizationDays: null },
            { organizationDays: 0 },
            { organizationDays: 1.5 },
            { organizationDays: 731 },
            { organizationDays: '1' },
        ]) {
            const proof = Object.assign({}, approved, change);
            expect(await run(() => Promise.resolve(proof)).expire(item)).toBe(false);
        }
        expect(await run(() => Promise.resolve(null)).expire(item)).toBe(false);
        await expect(
            run(() => Promise.reject(new Error('private owner reason'))).expire(item),
        ).rejects.toThrow(/^Conversation retention unavailable$/);
        expect(await db.query('SELECT id FROM conversation_messages')).toHaveLength(1);
    });

    it('requires explicit inheritance at the deployment limit and rejects an attempted extension', async () => {
        const proof = { ...approved, effectiveDays: 2, organizationDays: 2 };
        const target = { ...item, effectiveDays: 2 };
        expect(
            await run(
                () => Promise.resolve(proof),
                () => now,
                '1',
            ).expire(target),
        ).toBe(false);
        expect(
            await run(
                () => Promise.resolve(proof),
                () => now,
                '2',
            ).expire(target),
        ).toBe(false);
        expect(
            await run(
                () => Promise.resolve({ ...proof, organizationDays: null }),
                () => now,
                '2',
            ).expire(target),
        ).toBe(true);
    });

    it('does not use a stale or altered job input across an async boundary', async () => {
        const request = { ...item };
        const lock: LockedRetention = (tx, target) => {
            expect(tx.queryRunner?.isTransactionActive).toBe(true);
            expect(Object.isFrozen(target)).toBe(true);
            request.policyVersion = 'changed';
            return Promise.resolve({ ...approved, policyVersion: request.policyVersion });
        };
        expect(await run(lock).expire(request)).toBe(false);
        const clock = jest
            .fn()
            .mockReturnValueOnce(now)
            .mockReturnValueOnce(now - 1);
        expect(await run(() => Promise.resolve(approved), clock).expire(item)).toBe(false);
        const resolver = jest.fn();
        expect(await run(resolver, () => NaN).expire(item)).toBe(false);
        expect(await run(resolver).expire({ ...item, policyVersion: '' })).toBe(false);
        expect(await run(resolver).expire({ ...item, userId: 'not-a-uuid' })).toBe(false);
        expect(resolver).not.toHaveBeenCalled();
    });

    it.each([
        "UPDATE conversations SET kind='group'",
        "UPDATE conversations SET agentId='agent'",
        "UPDATE conversations SET contextType='work'",
        'UPDATE conversations SET lastMessageAt=NULL',
        "UPDATE conversations SET lastMessageAt='2020-02-31 00:00:00'",
        'UPDATE conversation_messages SET createdAt=NULL',
        "UPDATE conversation_messages SET createdAt='unreadable'",
        "UPDATE conversation_messages SET status='pending'",
        "UPDATE conversation_messages SET authorType='agent'",
        "UPDATE conversation_messages SET authorType='user', authorId='other'",
        'UPDATE conversation_messages SET tenantId=NULL',
        "UPDATE conversation_messages SET organizationId='another'",
        "UPDATE ever_si_chat_results SET user_id='another'",
        "UPDATE ever_si_chat_results SET conversation_id='another'",
        "INSERT INTO conversation_participants SELECT id,tenantId,organizationId,'other','user',NULL FROM conversations",
    ])('preserves uncertain ownership, activity or children (%s)', async (statement) => {
        await db.query(statement);
        expect(await run(() => Promise.resolve(approved)).expire(item)).toBe(false);
        expect(await db.query('SELECT id FROM conversations')).toHaveLength(1);
    });

    it('never evaluates a computed decision field or accepts a truthy permission value', async () => {
        const getter = jest.fn().mockReturnValue(true);
        const decision = Object.defineProperty({ ...approved }, 'deletionAllowed', {
            enumerable: true,
            get: getter,
        });
        expect(await run(() => Promise.resolve(decision)).expire(item)).toBe(false);
        expect(getter).not.toHaveBeenCalled();
        const malformed = Object.assign({}, approved, { deletionAllowed: 'true' });
        expect(await run(() => Promise.resolve(malformed)).expire(item)).toBe(false);
        expect(await db.query('SELECT id FROM conversation_messages')).toHaveLength(1);
    });

    it.each(['commit', 'rollback'])(
        'refuses to continue after the policy reader ends the transaction with %s',
        async (action) => {
            const lock: LockedRetention = async (tx) => {
                const runner = tx.queryRunner;
                if (!runner) throw new Error('Expected the job transaction');
                if (action === 'commit') await runner.commitTransaction();
                else await runner.rollbackTransaction();
                return approved;
            };
            await expect(run(lock).expire(item)).rejects.toThrow(
                'Conversation retention unavailable',
            );
            expect(await db.query('SELECT id FROM conversations')).toEqual([
                { id: item.conversationId },
            ]);
            expect(await db.query('SELECT id FROM conversation_messages')).toEqual([
                { id: 'message' },
            ]);
            expect(await db.query('SELECT message_id FROM ever_si_chat_results')).toEqual([
                { message_id: 'message' },
            ]);
        },
    );

    it('rolls back a cascade when a database trigger retained the parent', async () => {
        await db.query(`CREATE TRIGGER keep_parent AFTER DELETE ON conversations
           BEGIN INSERT INTO conversations (id) VALUES (old.id); END`);
        await expect(run(() => Promise.resolve(approved)).expire(item)).rejects.toThrow(
            'Conversation retention unavailable',
        );
        expect(await db.query('SELECT id FROM conversations')).toEqual([
            { id: item.conversationId },
        ]);
        expect(await db.query('SELECT id FROM conversation_messages')).toEqual([{ id: 'message' }]);
        expect(await db.query('SELECT message_id FROM ever_si_chat_results')).toEqual([
            { message_id: 'message' },
        ]);
    });

    it('restores the parent if the required cascade was disabled', async () => {
        await db.query('PRAGMA foreign_keys=OFF');
        await expect(run(() => Promise.resolve(approved)).expire(item)).rejects.toThrow(
            'Conversation retention unavailable',
        );
        expect(await db.query('SELECT id FROM conversations')).toHaveLength(1);
        expect(await db.query('SELECT id FROM conversation_messages')).toHaveLength(1);
        expect(await db.query('SELECT message_id FROM ever_si_chat_results')).toHaveLength(1);
    });
});
