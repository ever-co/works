import 'reflect-metadata';
import { deepStrictEqual } from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { DataSource, SelectQueryBuilder } from 'typeorm';
import { DISPLAY_ONLY_CONTEXT, hasDisplayOnlyContext } from '@ever-works/contracts';
import { PluginSecretEncService } from '@ever-works/agent/plugins';
import { ProtectedResults, type CurrentAuthority } from './protected-results';
import { RemovalSweepJob } from './jobs/removal-sweep.job';
import type { ChatAuthority, ChatMember } from './result-policy';
import {
    answer,
    insertMessage,
    key,
    mark,
    one,
    otherOrg,
    otherTenant,
    seedResults,
    signal,
    two,
} from './protected-results.helper-spec';

const enabled = { EVER_WORKS_SI_CHAT_ENABLED: 'true' };
const settings = process.env;
let db: DataSource;
let now: number;
let grants: Map<string, ChatAuthority>;
let secrets: PluginSecretEncService;
let results: ProtectedResults;
let job: RemovalSweepJob;
const current: CurrentAuthority = (member) => Promise.resolve(grants.get(key(member)) ?? null);
const rights = (ref = one) => grants.get(key(ref))!;
const clock = () => now;
interface StoredRow {
    message_id: string;
    payload: string | null;
    notice: string | null;
}
const rows = () => db.query<StoredRow[]>('SELECT * FROM ever_si_chat_results ORDER BY message_id');
const fresh = (read: CurrentAuthority = current) =>
    ProtectedResults.create(db, secrets, read, enabled, clock)!;

beforeEach(async () => {
    process.env = { ...settings, PLUGIN_SECRET_ENCRYPTION_KEY: randomBytes(32).toString('hex') };
    now = Date.UTC(2026, 11, 21);
    db = await new DataSource({ type: 'better-sqlite3', database: ':memory:' }).initialize();
    grants = await seedResults(db);
    secrets = new PluginSecretEncService();
    results = fresh();
    job = new RemovalSweepJob(results);
});
afterEach(async () => {
    process.env = settings;
    await db.destroy();
});

it('stays dormant without an exact switch and a bounded removal interval', () => {
    for (const flag of [undefined, '', 'false', 'TRUE', '1']) {
        expect(
            ProtectedResults.create(db, secrets, current, { EVER_WORKS_SI_CHAT_ENABLED: flag }),
        ).toBeUndefined();
    }
    for (const raw of ['4', '61', '0', 'NaN', ' 5', '5.1', '']) {
        expect(
            ProtectedResults.create(db, secrets, current, {
                ...enabled,
                EVER_WORKS_SI_CHAT_REMOVAL_MAX_MIN: raw,
            }),
        ).toBeUndefined();
    }
});

it('seals all answer data and keeps the ordinary row content-free across a restart', async () => {
    await (
        await results.begin(one)
    )(answer());
    const [stored] = await rows();
    expect(stored.payload?.startsWith('enc::v1::')).toBe(true);
    expect(JSON.stringify(stored)).not.toContain(mark);
    expect(JSON.stringify(await db.query('SELECT * FROM conversation_messages'))).not.toContain(
        mark,
    );
    const opened = await fresh().read(one);
    expect(opened).toEqual({ handling: DISPLAY_ONLY_CONTEXT, ...answer() });
    expect(hasDisplayOnlyContext(opened)).toBe(true);
    expect(await db.query('PRAGMA foreign_key_list(ever_si_chat_results)')).toEqual([
        expect.objectContaining({ table: 'conversation_messages', on_delete: 'CASCADE' }),
    ]);
});

it('requires a matching protected placeholder, a private thread, current rights and encryption', async () => {
    for (const ref of [two, otherOrg, otherTenant]) {
        const forged = { ...ref, messageId: one.messageId };
        await expect(results.begin(forged)).rejects.toThrow();
        await expect(results.read(forged)).rejects.toThrow();
    }
    const normal = { ...one, messageId: 'normal' };
    await insertMessage(db, normal, 'ordinary');
    await expect(results.begin(normal)).rejects.toThrow();
    await db.query("UPDATE conversations SET kind = 'group' WHERE id = ?", [two.conversationId]);
    await expect(results.begin(two)).rejects.toThrow();
    const wrong = fresh(() => Promise.resolve(rights(otherOrg)));
    await expect(wrong.begin(one)).rejects.toThrow();
    const save = await results.begin(one);
    await expect(save(answer('projects'))).rejects.toThrow();
    await expect(save({ ...answer(), results: [] })).rejects.toThrow();
    process.env = { ...settings, PLUGIN_SECRET_ENCRYPTION_KEY: '' };
    secrets = new PluginSecretEncService();
    await expect(fresh().begin(one)).rejects.toThrow();
    expect(await rows()).toEqual([]);
});

it('removes the whole derived answer immediately but preserves unrelated grants and conversations', async () => {
    await (
        await results.begin(one)
    )(answer());
    const safe = { ...one, messageId: 'safe' };
    await insertMessage(db, safe);
    await (
        await results.begin(safe)
    )(answer('documents'));
    rights().grants = { documents: 1 };
    rights().sendChoicesVersion = 'narrowed';
    const removed = { handling: DISPLAY_ONLY_CONTEXT, removed: 'tasks' };
    expect(await results.read(one)).toEqual(removed);
    expect(await results.read(safe)).toMatchObject({ answer: mark });
    const [retired] = await rows();
    expect(retired).toMatchObject({ payload: null, lineage: null, due: null, notice: 'tasks' });
    expect(JSON.stringify(retired)).not.toContain(mark);
    rights().grants.tasks = 2;
    await expect((await results.begin(one))(answer())).rejects.toThrow();
    expect(await fresh().read(one)).toEqual(removed);
});

it.each(['membership', 'tie', 'type'])(
    'rejects stale %s epochs on a missed removal followed by reinstatement',
    async (change: string) => {
        const late = { ...one, messageId: 'late' };
        await insertMessage(db, late);
        const pending = await results.begin(late);
        await (
            await results.begin(one)
        )(answer());
        if (change === 'membership') rights().membershipEpoch++;
        if (change === 'tie') rights().tieEpoch++;
        if (change === 'type') rights().grants.tasks = 2;
        await expect(pending(answer())).rejects.toThrow();
        expect(await job.sendChoicesChanged(one)).toEqual({ checked: 1, removed: 1, pending: 0 });
        expect(await fresh().read(one)).toMatchObject({
            removed: change === 'type' ? 'tasks' : 'access',
        });
        expect(await rows()).toHaveLength(1);
    },
);

it('scopes member and tie events across members, organizations and tenants, including duplicate delivery', async () => {
    for (const ref of [one, two, otherOrg, otherTenant]) await (await results.begin(ref))(answer());
    grants.clear();
    expect(await job.memberLeft(one)).toEqual({ checked: 1, removed: 1, pending: 0 });
    expect(await job.memberLeft(one)).toEqual({ checked: 0, removed: 0, pending: 0 });
    expect(await job.tieEnded(one)).toEqual({ checked: 1, removed: 1, pending: 0 });
    const live = (await rows()).filter((row) => row.payload !== null);
    expect(live.map((row) => row.message_id).sort()).toEqual(['fourth', 'third']);
});

it('refuses cross-message ciphertext even with the same authority', async () => {
    const next = { ...one, messageId: 'next' };
    await insertMessage(db, next);
    await (
        await results.begin(one)
    )(answer());
    await (
        await results.begin(next)
    )(answer());
    const [first] = await rows();
    await db.query('UPDATE ever_si_chat_results SET payload = ? WHERE message_id = ?', [
        first.payload,
        next.messageId,
    ]);
    await expect(results.read(next)).rejects.toThrow();
    await expect(results.read(one)).resolves.toMatchObject({ answer: mark });
});

it('denies an unavailable authority without erasing unconfirmed records, then catches up', async () => {
    await (
        await results.begin(one)
    )(answer());
    await (
        await results.begin(two)
    )(answer());
    grants.clear();
    const faulty = fresh(async (member) => {
        if (member.userId === one.userId) throw new Error('Temporary outage');
        return null;
    });
    await expect(faulty.read(one)).rejects.toThrow();
    expect(await new RemovalSweepJob(faulty).tieEnded(one)).toEqual({
        checked: 2,
        removed: 1,
        pending: 1,
    });
    now += 59 * 60000;
    expect(await job.catchUp(one)).toEqual({ checked: 1, removed: 1, pending: 0 });
    expect((await rows()).every((row) => row.payload === null)).toBe(true);
});

it('processes a full scoped backlog inside the hour with a new job instance', async () => {
    for (let i = 0; i < 53; ++i) {
        const ref = { ...one, messageId: 'entry-' + i };
        await insertMessage(db, ref);
        await (
            await results.begin(ref)
        )(answer());
    }
    expect(await job.catchUp(one)).toMatchObject({ checked: 0 });
    rights().grants = { documents: 1 };
    now += 30 * 60000;
    const restarted = new RemovalSweepJob(fresh());
    expect(await restarted.catchUp(one)).toEqual({ checked: 53, removed: 53, pending: 0 });
    expect(await restarted.catchUp(one)).toMatchObject({ checked: 0 });
    expect((await rows()).every((row) => row.payload === null && row.notice === 'tasks')).toBe(
        true,
    );
}, 15000);

it.each([
    "UPDATE conversations SET agentId = 'agent'",
    "UPDATE conversations SET contextType = 'task', contextId = 'task-id'",
    "UPDATE conversation_messages SET tenantId = 'other-tenant'",
    "UPDATE conversation_messages SET organizationId = 'other-org'",
    'UPDATE conversation_messages SET organizationId = NULL',
    "UPDATE conversation_messages SET replyToMessageId = 'agent-reply'",
    "UPDATE conversation_messages SET parts = '[]'",
    "UPDATE conversation_messages SET authorType = 'agent'",
    "UPDATE conversation_messages SET authorId = 'agent'",
    "UPDATE conversation_messages SET mentions = '[]'",
    "UPDATE conversation_messages SET attachments = '[]'",
    "UPDATE conversation_messages SET status = 'failed'",
    "INSERT INTO conversation_participants VALUES ('conversation', 'agent', 'agent', NULL)",
    "INSERT INTO conversation_participants VALUES ('conversation', 'user', 'other', NULL)",
    "INSERT INTO conversation_participants VALUES ('conversation', 'user', 'member', 'left')",
])(
    'refuses a shared or non-private placeholder before and after generation (%s)',
    async (statement: string) => {
        const save = await results.begin(one);
        await db.query(statement);
        await expect(save(answer())).rejects.toThrow();
        await expect(results.begin(one)).rejects.toThrow();
        expect(await rows()).toEqual([]);
    },
);

it('does not widen an incomplete member event to the whole organization', async () => {
    await (
        await results.begin(one)
    )(answer());
    grants.clear();
    await expect(
        job.memberLeft({ ...one, userId: undefined } as unknown as ChatMember),
    ).rejects.toThrow();
    expect((await rows())[0].notice).toBeNull();
    expect(await job.memberLeft(one)).toMatchObject({ removed: 1 });
});

it('treats a malformed authorization response as an outage, never a withdrawal', async () => {
    await (
        await results.begin(one)
    )(answer());
    const broken = fresh(() =>
        Promise.resolve({ ...rights(), grants: new Map() as ChatAuthority['grants'] }),
    );
    await expect(broken.read(one)).rejects.toThrow();
    expect(await new RemovalSweepJob(broken).sendChoicesChanged(one)).toEqual({
        checked: 1,
        removed: 0,
        pending: 1,
    });
    expect(await results.read(one)).toMatchObject({ answer: mark });
});

it.each([
    'inherited grant',
    'hidden grant',
    'grant accessor',
    'tie accessor',
    'inherited membership',
])('keeps the answer sealed for retry on an inconclusive snapshot (%s)', async (issue) => {
    await (
        await results.begin(one)
    )(answer());
    const before = await rows();
    let value = { ...rights(), grants: { ...rights().grants } };
    if (issue === 'inherited grant') value.grants = Object.create({ tasks: 1 });
    if (issue === 'hidden grant')
        Object.defineProperty(value.grants, 'tasks', { enumerable: false });
    if (issue === 'grant accessor') Object.defineProperty(value.grants, 'tasks', { get: () => 1 });
    if (issue === 'tie accessor') Object.defineProperty(value, 'tieEpoch', { get: () => 1 });
    if (issue === 'inherited membership') {
        const { membershipEpoch, ...rest } = value;
        value = Object.assign(Object.create({ membershipEpoch }), rest);
    }
    const broken = fresh(() => Promise.resolve(value));
    await expect(broken.begin(one)).rejects.toThrow('Protected answer unavailable');
    await expect(broken.read(one)).rejects.toThrow('Protected answer unavailable');
    expect(await new RemovalSweepJob(broken).sendChoicesChanged(one)).toEqual({
        checked: 1,
        removed: 0,
        pending: 1,
    });
    expect(await rows()).toEqual(before);
    expect(await fresh().read(one)).toMatchObject({ answer: mark });
});

it('accepts explicit grants with a null prototype and honors a confirmed empty grant set', async () => {
    rights().grants = Object.assign(Object.create(null), rights().grants);
    await (
        await results.begin(one)
    )(answer());
    expect(await fresh().read(one)).toMatchObject({ answer: mark });
    rights().grants = {};
    expect(await job.sendChoicesChanged(one)).toEqual({ checked: 1, removed: 1, pending: 0 });
    expect(await fresh().read(one)).toEqual({ handling: DISPLAY_ONLY_CONTEXT, removed: 'tasks' });
});

it('never serves a previously authorized answer after a concurrent sweep retired it', async () => {
    await db.query(
        "INSERT INTO conversation_participants VALUES ('conversation', 'user', 'member', NULL)",
    );
    await (
        await results.begin(one)
    )(answer());
    const started = signal();
    const resumed = signal();
    const reader = fresh(async () => {
        const previous = structuredClone(rights());
        started.resolve();
        await resumed.promise;
        return previous;
    });
    const waiting = reader.read(one);
    await started.promise;
    rights().grants = { documents: 1 };
    try {
        expect(await job.sendChoicesChanged(one)).toEqual({ checked: 1, removed: 1, pending: 0 });
    } finally {
        resumed.resolve();
    }
    expect(await waiting).toEqual({ handling: DISPLAY_ONLY_CONTEXT, removed: 'tasks' });
});

it.each([
    {
        label: 'detached organization',
        change: 'UPDATE conversations SET organizationId=NULL WHERE id=?',
    },
    { label: 'changed owner', change: "UPDATE conversations SET userId='someone-else' WHERE id=?" },
    {
        label: 'changed message',
        change: "UPDATE conversation_messages SET content='ordinary' WHERE conversationId=?",
    },
    {
        label: 'shared thread',
        change: "INSERT INTO conversation_participants VALUES (?, 'user', 'guest', NULL)",
    },
])('checks the $label in the final retained-row read', async ({ change }) => {
    for (const ref of [one, two]) await (await results.begin(ref))(answer());
    const decrypt = jest.spyOn(secrets, 'decryptValue');
    let checked = false;
    const reader = fresh(async (member) => {
        const currentRights = await current(member);
        checked = true;
        return currentRights;
    });
    // Interleave a real parent change immediately before the retained row
    // is fetched for display. Do not stub the result of either statement.
    let changed = false;
    const select = SelectQueryBuilder.prototype.getRawOne;
    const interleave = {
        async getRawOne() {
            if (checked && !changed && this.getQuery().includes('ever_si_chat_results')) {
                changed = true;
                await db.query(change, [one.conversationId]);
            }
            return select.call(this);
        },
    } satisfies ThisType<SelectQueryBuilder<Record<string, unknown>>>;
    const query = jest
        .spyOn(SelectQueryBuilder.prototype, 'getRawOne')
        .mockImplementation(interleave.getRawOne);
    try {
        await expect(reader.read(one)).rejects.toThrow('Protected answer unavailable');
        expect(changed).toBe(true);
        expect(decrypt).not.toHaveBeenCalled();
    } finally {
        query.mockRestore();
    }
    expect(await job.memberLeft(one)).toEqual({ checked: 1, removed: 1, pending: 0 });
    expect(await job.memberLeft(one)).toEqual({ checked: 0, removed: 0, pending: 0 });
    expect((await rows())[0]).toMatchObject({
        notice: 'access',
        payload: null,
        lineage: null,
        due: null,
    });
    await expect(fresh().read(one)).rejects.toThrow('Protected answer unavailable');
    expect(await fresh().read(two)).toMatchObject({ answer: mark });
});

it('retiring during an ownership change cannot deliver a notice to the former owner', async () => {
    await (
        await results.begin(one)
    )(answer());
    const decrypt = jest.spyOn(secrets, 'decryptValue');
    const reader = fresh(async () => {
        await db.query("UPDATE conversations SET userId='someone-else' WHERE id=?", [
            one.conversationId,
        ]);
        return null;
    });
    await expect(reader.read(one)).rejects.toThrow('Protected answer unavailable');
    expect(decrypt).not.toHaveBeenCalled();
    expect((await rows())[0]).toMatchObject({
        notice: 'access',
        payload: null,
        lineage: null,
        due: null,
    });
});

it.each([
    {
        label: 'empty notice on a live answer',
        change: "UPDATE ever_si_chat_results SET notice='' WHERE message_id=?",
    },
    {
        label: 'residual payload',
        change: "UPDATE ever_si_chat_results SET notice='tasks', lineage=NULL, due=NULL WHERE message_id=?",
    },
    {
        label: 'residual lineage',
        change: "UPDATE ever_si_chat_results SET notice='tasks', payload=NULL, due=NULL WHERE message_id=?",
    },
    {
        label: 'residual deadline',
        change: "UPDATE ever_si_chat_results SET notice='tasks', payload=NULL, lineage=NULL WHERE message_id=?",
    },
])('withholds an inconsistent retirement and reports it pending ($label)', async ({ change }) => {
    for (const ref of [one, two]) await (await results.begin(ref))(answer());
    await db.query(change, [one.messageId]);
    const [before] = await rows();
    const decrypt = jest.spyOn(secrets, 'decryptValue');
    const authority = jest.fn(current);
    const restarted = fresh(authority);
    const sweep = new RemovalSweepJob(restarted);
    await expect(restarted.read(one)).rejects.toThrow('Protected answer unavailable');
    const pending = { checked: 1, removed: 0, pending: 1 };
    expect(await sweep.catchUpAll()).toEqual(pending);
    expect(await sweep.memberLeft(one)).toEqual(pending);
    expect(await sweep.catchUp(otherOrg)).toEqual({ checked: 0, removed: 0, pending: 0 });
    expect(await sweep.tieEnded(otherTenant)).toEqual({ checked: 0, removed: 0, pending: 0 });
    expect(authority).not.toHaveBeenCalled();
    expect(decrypt).not.toHaveBeenCalled();
    grants.delete(key(two));
    expect(await sweep.sendChoicesChanged(one)).toEqual({ checked: 2, removed: 1, pending: 1 });
    expect((await rows())[0]).toEqual(before);
    expect(await results.read(two)).toEqual({ handling: DISPLAY_ONLY_CONTEXT, removed: 'access' });
});

it.each(['retire', 'renew'])('keeps an incomplete competing %s pending', async (action) => {
    await (
        await results.begin(one)
    )(answer());
    const competing = fresh(async (member) => {
        await db.query("UPDATE ever_si_chat_results SET notice='tasks', payload=NULL, due=NULL");
        return action === 'retire' ? null : current(member);
    });
    expect(await new RemovalSweepJob(competing).memberLeft(one)).toEqual({
        checked: 1,
        removed: 0,
        pending: 1,
    });
    await expect(results.read(one)).rejects.toThrow('Protected answer unavailable');
});

it('rechecks the terminal shape immediately before returning a notice', async () => {
    await (
        await results.begin(one)
    )(answer());
    const reader = fresh(async (member) => {
        await db.query("UPDATE ever_si_chat_results SET notice='tasks'");
        return current(member);
    });
    await expect(reader.read(one)).rejects.toThrow('Protected answer unavailable');
});

it('maps an empty code on a fully cleared retirement to the fixed access notice', async () => {
    await (
        await results.begin(one)
    )(answer());
    grants.clear();
    expect(await job.memberLeft(one)).toMatchObject({ removed: 1 });
    await db.query("UPDATE ever_si_chat_results SET notice=''");
    expect(await fresh().read(one)).toEqual({ handling: DISPLAY_ONLY_CONTEXT, removed: 'access' });
    expect(await job.catchUpAll()).toEqual({ checked: 0, removed: 0, pending: 0 });
});

it('rejects passthrough encryption and returns a fixed notice even if a notice is malformed', async () => {
    const passthrough = ProtectedResults.create(
        db,
        {
            isEnabled: () => true,
            encryptValue: (value) => String(value),
            decryptValue: (value) => value,
        },
        current,
        enabled,
        clock,
    )!;
    await expect((await passthrough.begin(one))(answer())).rejects.toThrow();
    expect(await rows()).toEqual([]);
    const save = await results.begin(one);
    await save(answer());
    await expect(save(answer())).rejects.toThrow('Protected answer unavailable');
    grants.clear();
    expect(await job.tieEnded(one)).toMatchObject({ removed: 1 });
    await db.query('UPDATE ever_si_chat_results SET notice = ?', [mark]);
    expect(await fresh().read(one)).toEqual({ handling: DISPLAY_ONLY_CONTEXT, removed: 'access' });
});

it.each([null, '', '{', '{}', '[]', '{"grants":{}}'])(
    'retires corrupt stored lineage as a generic notice without a retry loop (%s)',
    async (bad: string | null) => {
        await (
            await results.begin(one)
        )(answer());
        await (
            await results.begin(two)
        )(answer());
        await db.query('UPDATE ever_si_chat_results SET lineage = ? WHERE message_id = ?', [
            bad,
            one.messageId,
        ]);
        const unreachable = fresh(() => Promise.reject(new Error('Unavailable')));
        const check = new RemovalSweepJob(unreachable);
        expect(await check.sendChoicesChanged(one)).toEqual({ checked: 2, removed: 1, pending: 1 });
        expect(await check.memberLeft(one)).toEqual({ checked: 0, removed: 0, pending: 0 });
        expect(await results.read(one)).toEqual({
            handling: DISPLAY_ONLY_CONTEXT,
            removed: 'access',
        });
        expect(await results.read(two)).toMatchObject({ answer: mark });
    },
);

it('retires a corrupt grant map during a read without returning any result fields', async () => {
    await (
        await results.begin(one)
    )(answer());
    const [{ lineage }] = await db.query('SELECT lineage FROM ever_si_chat_results');
    await db.query('UPDATE ever_si_chat_results SET lineage = ?', [
        JSON.stringify({ ...JSON.parse(lineage), grants: {} }),
    ]);
    expect(await results.read(one)).toEqual({ handling: DISPLAY_ONLY_CONTEXT, removed: 'access' });
    expect((await rows())[0]).toMatchObject({
        payload: null,
        lineage: null,
        due: null,
        notice: 'access',
    });
});

it('preserves active grants across unrelated send-choice version changes', async () => {
    await (
        await results.begin(one)
    )(answer());
    rights().sendChoicesVersion = 'other-change';
    rights().grants.projects = 2;
    expect(await job.sendChoicesChanged(one)).toEqual({ checked: 1, removed: 0, pending: 0 });
    expect(await results.read(one)).toMatchObject({ answer: mark });
});

it('distinguishes infrastructure failure from a duplicate and never exposes a bound value', async () => {
    await db.query(
        "CREATE TRIGGER unavailable BEFORE INSERT ON ever_si_chat_results BEGIN SELECT RAISE(ABORT, 'SYNTHETIC_PROTECTED_DATA'); END",
    );
    const save = await results.begin(one);
    const error = await save(answer()).then(
        () => null,
        (failure: unknown) => failure,
    );
    expect(error).toMatchObject({
        name: 'ProtectedResultStorageError',
        message: 'Protected answer storage unavailable',
    });
    expect(JSON.stringify(error)).not.toContain(mark);
    expect(JSON.stringify(error)).not.toContain('enc::');
    expect(await rows()).toEqual([]);
});

it('checks the aggregate plaintext limit in UTF-8 bytes before sealing', async () => {
    const encrypt = jest.spyOn(secrets, 'encryptValue');
    const sample = answer();
    sample.answer = 'x';
    sample.results[0].payload = 'a'.repeat(32000);
    await (
        await results.begin(one)
    )(sample);
    const overhead = Buffer.byteLength(String(encrypt.mock.calls[0][0])) - 1;
    const edge = { ...one, messageId: 'filled' };
    const over = { ...one, messageId: 'excess' };
    await insertMessage(db, edge);
    await insertMessage(db, over);
    const exact = 'x'.repeat(46000 - overhead);
    await (
        await results.begin(edge)
    )({ ...sample, answer: exact });
    expect(Buffer.byteLength(String(encrypt.mock.calls[1][0]))).toBe(46000);
    const saved = (await rows()).find((row) => row.message_id === edge.messageId)!;
    expect(Buffer.byteLength(saved.payload!)).toBeLessThanOrEqual(64000);
    expect(await results.read(edge)).toMatchObject({ answer: exact });
    await expect(
        (await results.begin(over))({ ...sample, answer: exact.slice(1) + 'é' }),
    ).rejects.toThrow();
    expect(encrypt).toHaveBeenCalledTimes(2);
    expect(await rows()).toHaveLength(2);
});

it('retires detached organization data even if the authority no longer resolves it', async () => {
    for (const ref of [one, two]) await (await results.begin(ref))(answer());
    await db.query('UPDATE conversations SET organizationId=NULL WHERE id=?', [one.conversationId]);
    await db.query('UPDATE conversation_messages SET organizationId=NULL WHERE id=?', [
        one.messageId,
    ]);
    const unavailable = fresh(() => Promise.reject(new Error('Unavailable')));
    expect(await new RemovalSweepJob(unavailable).tieEnded(one)).toEqual({
        checked: 2,
        removed: 1,
        pending: 1,
    });
    expect((await rows())[0]).toMatchObject({
        notice: 'access',
        payload: null,
        lineage: null,
        due: null,
    });
    expect(await results.read(two)).toMatchObject({ answer: mark });
});

describe('unscheduled active answers', () => {
    const unschedule = () => db.query('UPDATE ever_si_chat_results SET due=NULL');
    const idle = { checked: 0, removed: 0, pending: 0 };
    const renewed = { checked: 1, removed: 0, pending: 0 };
    const pending = { checked: 1, removed: 0, pending: 1 };
    const retired = { checked: 1, removed: 1, pending: 0 };

    it('schedules only the confirmed scope and leaves other organizations untouched', async () => {
        for (const ref of [one, otherOrg, otherTenant]) await (await results.begin(ref))(answer());
        await unschedule();
        const [before, ...neighbors] = await rows();
        const decrypt = jest.spyOn(secrets, 'decryptValue');
        expect(await job.catchUp(one)).toEqual(renewed);
        expect(await rows()).toEqual([
            { ...before, due: String(now + 1800000).padStart(16, '0') },
            ...neighbors,
        ]);
        expect(await job.catchUp(one)).toEqual(idle);
        grants.clear();
        expect(await new RemovalSweepJob(fresh()).catchUpAll()).toEqual({
            checked: 2,
            removed: 2,
            pending: 0,
        });
        now += 1800000;
        expect(await job.catchUpAll()).toEqual(retired);
        expect(decrypt).not.toHaveBeenCalled();
    });

    it('renews a missing deadline on a positive scoped event', async () => {
        await (
            await results.begin(one)
        )(answer());
        await unschedule();
        expect(await job.sendChoicesChanged(one)).toEqual(renewed);
        expect((await rows())[0]).toMatchObject({ due: String(now + 1800000).padStart(16, '0') });
    });

    it.each(['outage', 'expired', 'lost update'])(
        'stays pending on %s and retries after restart',
        async (failure) => {
            await (
                await results.begin(one)
            )(answer());
            await unschedule();
            const before = await rows();
            if (failure === 'lost update')
                await db.query(
                    'CREATE TRIGGER skip_schedule BEFORE UPDATE OF due ON ever_si_chat_results WHEN NEW.notice IS NULL BEGIN SELECT RAISE(IGNORE); END',
                );
            const uncertain = fresh(async (member) => {
                if (failure === 'outage') throw new Error('inconclusive');
                if (failure === 'expired') now += 1800000;
                return current(member);
            });
            expect(await uncertain.catchUpAll()).toEqual(pending);
            expect(await rows()).toEqual(before);
            grants.clear();
            expect(await fresh().catchUpAll()).toEqual(retired);
            expect(await fresh().catchUpAll()).toEqual(idle);
        },
    );

    it.each(['renew', 'retire'])(
        'preserves a concurrent %s on a missing deadline',
        async (action) => {
            await (
                await results.begin(one)
            )(answer());
            await unschedule();
            const slow = fresh(async () => {
                const old = structuredClone(rights());
                now += 20;
                if (action === 'retire') grants.clear();
                await job.memberLeft(one);
                return old;
            });
            expect(await slow.catchUpAll()).toEqual(renewed);
            expect((await rows())[0]).toMatchObject(
                action === 'retire'
                    ? { notice: 'access', payload: null, lineage: null, due: null }
                    : { notice: null, due: String(now + 1800000).padStart(16, '0') },
            );
        },
    );

    it('resumes past the hundredth unscheduled record without skipping the lookahead', async () => {
        for (let i = 0; i < 101; i++) {
            const ref = { ...one, messageId: 'missing-' + String(i).padStart(3, '0') };
            await insertMessage(db, ref);
            await (
                await results.begin(ref)
            )(answer());
        }
        await unschedule();
        grants.clear();
        const first = await job.catchUpAll();
        expect(first).toMatchObject({ checked: 100, removed: 100, pending: 0 });
        const cursor: unknown = JSON.parse(JSON.stringify(first.next));
        deepStrictEqual(cursor, { mode: 'all-due', cutoff: now, after: 'missing-099' } as const);
        expect(await fresh().catchUpAll(cursor)).toEqual(retired);
        expect(await fresh().catchUpAll()).toEqual(idle);
    }, 30000);
});

describe.each([5, 60])('removal window of %i minutes', (minutes) => {
    const half = minutes * 30000;
    const config = { ...enabled, EVER_WORKS_SI_CHAT_REMOVAL_MAX_MIN: String(minutes) };
    const store = (resolve: CurrentAuthority = current) => {
        const configured = ProtectedResults.create(db, secrets, resolve, config, clock);
        if (!configured) {
            throw new Error('Expected enabled protected results fixture');
        }
        return configured;
    };
    const unavailable = 'Protected answer unavailable';
    const slow = (target: number, elapsed: number) => {
        let checks = 0;
        return store((member) => {
            if (++checks === target) now += elapsed;
            return current(member);
        });
    };

    it.each([-1, half, half + 1])(
        'rejects late or reversed pre-insert checks (%i ms)',
        async (elapsed) => {
            const save = await slow(2, elapsed).begin(one);
            await expect(save(answer())).rejects.toThrow(unavailable);
            expect(await rows()).toEqual([]);
        },
    );

    it('does not start a generation on an expired positive check', async () => {
        await expect(slow(1, half).begin(one)).rejects.toThrow(unavailable);
        expect(await rows()).toEqual([]);
    });

    it('retains the original due time after a slow check and a post-insert outage', async () => {
        const startedAt = now;
        let checks = 0;
        const writer = store(() => {
            if (++checks === 3) return Promise.reject(new Error('inconclusive'));
            const snapshot = structuredClone(rights());
            if (checks === 2) {
                grants.clear();
                now += half - 1;
            }
            return Promise.resolve(snapshot);
        });
        await expect((await writer.begin(one))(answer())).rejects.toThrow(unavailable);
        const restarted = new RemovalSweepJob(store());
        expect(await restarted.catchUpAll()).toEqual({ checked: 0, removed: 0, pending: 0 });
        expect(now).toBe(startedAt + half - 1);
        now += 1;
        expect(await restarted.catchUpAll()).toEqual({ checked: 1, removed: 1, pending: 0 });
        expect((await rows())[0]).toMatchObject({
            notice: 'access',
            payload: null,
            lineage: null,
            due: null,
        });
    });

    it.each([half, half + 1])('does not confirm a stale stored answer (%i ms)', async (elapsed) => {
        const save = await slow(3, elapsed).begin(one);
        await expect(save(answer())).rejects.toThrow(unavailable);
        grants.clear();
        expect(await store().catchUpAll()).toEqual({ checked: 1, removed: 1, pending: 0 });
    });

    it('detects a reversal between the last two storage checks', async () => {
        let checks = 0;
        const writer = store((member) => {
            if (++checks === 2) now += 20;
            if (checks === 3) now -= 10;
            return current(member);
        });
        await expect((await writer.begin(one))(answer())).rejects.toThrow(unavailable);
        expect(await store().read(one)).toMatchObject({ answer: mark });
    });

    it('never decrypts after a stale display check and permits a fresh retry', async () => {
        await (
            await store().begin(one)
        )(answer());
        const decrypt = jest.spyOn(secrets, 'decryptValue');
        await expect(slow(1, half).read(one)).rejects.toThrow(unavailable);
        expect(decrypt).not.toHaveBeenCalled();
        expect(await store().read(one)).toMatchObject({ answer: mark });
    });

    it('leaves a late inconclusive recheck due for retry without extending the deadline', async () => {
        let checks = 0;
        const writer = store(async (member) => {
            if (++checks === 2) now += half - 1;
            if (checks === 3) {
                now += 2;
                throw new Error('inconclusive');
            }
            return current(member);
        });
        await expect((await writer.begin(one))(answer())).rejects.toThrow(unavailable);
        const [before] = await rows();
        const offline = store(() => Promise.reject(new Error('offline')));
        expect(await offline.catchUpAll()).toEqual({ checked: 1, removed: 0, pending: 1 });
        expect(await rows()).toEqual([before]);
        grants.clear();
        expect(await store().catchUpAll()).toEqual({ checked: 1, removed: 1, pending: 0 });
    });

    it('honors a late confirmed withdrawal even after the storage deadline', async () => {
        let checks = 0;
        const writer = store(async (member) => {
            if (++checks !== 3) return current(member);
            now += half + 1;
            return null;
        });
        await expect((await writer.begin(one))(answer())).rejects.toThrow(unavailable);
        expect((await rows())[0]).toMatchObject({
            notice: 'access',
            payload: null,
            lineage: null,
            due: null,
        });
    });
});

it('retires a bundle if the last pre-insert authority response was already stale', async () => {
    const started = signal();
    const resumed = signal();
    let calls = 0;
    const racing = fresh(async () => {
        if (++calls !== 2) return grants.get(key(one)) ?? null;
        const previous = structuredClone(rights());
        started.resolve();
        await resumed.promise;
        return previous;
    });
    const writing = (await racing.begin(one))(answer());
    await started.promise;
    grants.clear();
    resumed.resolve();
    await expect(writing).rejects.toThrow('Protected answer unavailable');
    expect((await rows())[0]).toMatchObject({
        notice: 'access',
        payload: null,
        lineage: null,
        due: null,
    });
    expect(await results.read(one)).toEqual({ handling: DISPLAY_ONLY_CONTEXT, removed: 'access' });
});
