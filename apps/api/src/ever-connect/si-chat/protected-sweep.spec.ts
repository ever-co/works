import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import { DISPLAY_ONLY_CONTEXT } from '@ever-works/contracts';
import { PluginSecretEncService } from '@ever-works/agent/plugins';
import { ProtectedResults, type CurrentAuthority } from './protected-results';
import { RemovalSweepJob } from './jobs/removal-sweep.job';
import { authority, type ChatAuthority } from './result-policy';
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

const settings = process.env;
let db: DataSource;
let now: number;
let grants: Map<string, ChatAuthority>;
let secrets: PluginSecretEncService;
let results: ProtectedResults;
let job: RemovalSweepJob;
const rights = (ref = one) => {
    const value = grants.get(key(ref));
    if (!value) throw new Error('Expected an active fixture grant');
    return value;
};
const current: CurrentAuthority = (member) => Promise.resolve(grants.get(key(member)) ?? null);
const fresh = (read: CurrentAuthority = current, minutes = 60, clock = () => now) => {
    const store = ProtectedResults.create(
        db,
        secrets,
        read,
        { EVER_WORKS_SI_CHAT_ENABLED: 'true', EVER_WORKS_SI_CHAT_REMOVAL_MAX_MIN: String(minutes) },
        clock,
    );
    if (!store) throw new Error('Expected the enabled fixture');
    return store;
};
const rows = () =>
    db.query<{ message_id: string; payload: string | null }[]>(
        'SELECT * FROM ever_si_chat_results ORDER BY message_id',
    );

beforeEach(async () => {
    now = Date.UTC(2026, 11, 21);
    process.env = { ...settings, PLUGIN_SECRET_ENCRYPTION_KEY: randomBytes(32).toString('hex') };
    secrets = new PluginSecretEncService();
    db = await new DataSource({ type: 'better-sqlite3', database: ':memory:' }).initialize();
    grants = await seedResults(db);
    results = fresh();
    job = new RemovalSweepJob(results);
});
afterEach(async () => {
    process.env = settings;
    await db.destroy();
});

it('refuses non-records and malformed authority without treating them as withdrawn grants', () => {
    const snapshot = rights();
    for (const invalid of [undefined, null, 0, 'unavailable', Object.assign([], snapshot)]) {
        expect(() => authority(one, invalid)).toThrow('Protected answer unavailable');
        expect(() => authority(one, { ...snapshot, grants: invalid })).toThrow(
            'Protected answer unavailable',
        );
    }
});

async function insertEntries(count: number) {
    for (let i = 0; i < count; i++) {
        const ref = { ...one, messageId: 'entry-' + String(i).padStart(3, '0') };
        await insertMessage(db, ref);
        await (
            await results.begin(ref)
        )(answer());
    }
}

it('bounds each check and resumes a serialized cursor after a restart with fresh authority', async () => {
    await insertEntries(102);
    const first = await job.memberLeft(one);
    expect(first).toMatchObject({ checked: 100, removed: 0, pending: 0 });
    expect(first.next).toBeDefined();
    const cursor = JSON.parse(JSON.stringify(first.next));
    expect(JSON.stringify(cursor)).not.toContain(mark);
    const restarted = new RemovalSweepJob(fresh());
    await expect(restarted.memberLeft(two, cursor)).rejects.toThrow();
    await expect(restarted.memberLeft(otherOrg, cursor)).rejects.toThrow();
    await expect(restarted.memberLeft(otherTenant, cursor)).rejects.toThrow();
    await expect(restarted.sendChoicesChanged(one, cursor)).rejects.toThrow();
    await expect(restarted.catchUp(one, cursor)).rejects.toThrow();
    await expect(restarted.memberLeft(one, { ...cursor, after: '' })).rejects.toThrow();
    rights().membershipEpoch++;
    expect(await restarted.memberLeft(one, cursor)).toEqual({ checked: 2, removed: 2, pending: 0 });
    expect(await restarted.memberLeft(one, cursor)).toEqual({ checked: 0, removed: 0, pending: 0 });
    expect(await results.read({ ...one, messageId: 'entry-101' })).toEqual({
        handling: DISPLAY_ONLY_CONTEXT,
        removed: 'access',
    });
    // A replay of the original event still covers the first 100 under their current grants.
    expect(await restarted.memberLeft(one)).toEqual({ checked: 100, removed: 100, pending: 0 });
    expect((await rows()).every((row) => row.payload === null)).toBe(true);
}, 30000);

it.each([
    { minutes: 5, limit: 750 },
    { minutes: 60, limit: 9000 },
])(
    'continues past a stalled authority within a $minutes minute window',
    async ({ minutes, limit }) => {
        const initial = fresh(current, minutes);
        for (const ref of [one, two]) await (await initial.begin(ref))(answer());
        const [original] = await rows();
        grants.delete(key(two));
        now += minutes * 30000;
        const began = signal();
        const delayed = signal();
        let stopped = false;
        const stalled = fresh(async (member, cancellation?: AbortSignal) => {
            if (key(member) !== key(one)) return current(member);
            cancellation?.addEventListener('abort', () => {
                stopped = true;
            });
            began.resolve();
            await delayed.promise;
            // A late negative result must not remove a row outside the pass.
            return null;
        }, minutes);
        jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
        try {
            const pass = stalled.catchUpAll();
            await began.promise;
            await jest.advanceTimersByTimeAsync(limit - 1);
            expect(stopped).toBe(false);
            await jest.advanceTimersByTimeAsync(1);
            expect(stopped).toBe(true);
            // Keep the uncooperative read unresolved until the pass has returned.
            expect(await pass).toEqual({ checked: 2, removed: 1, pending: 1 });
            expect(jest.getTimerCount()).toBe(0);
        } finally {
            delayed.resolve();
            jest.useRealTimers();
        }
        const [kept, retired] = await rows();
        expect(kept).toEqual(original);
        expect(retired.payload).toBeNull();
        expect(await initial.catchUpAll()).toEqual({ checked: 1, removed: 0, pending: 0 });
        expect(await initial.catchUpAll()).toEqual({ checked: 0, removed: 0, pending: 0 });
    },
);

it('finds due answers without a live organization list and never opens result bodies', async () => {
    for (const ref of [one, two, otherOrg, otherTenant]) await (await results.begin(ref))(answer());
    const decrypt = jest.spyOn(secrets, 'decryptValue');
    grants.delete(key(otherOrg));
    delete rights(otherTenant).grants.tasks;
    await db.query('UPDATE conversations SET organizationId=NULL WHERE id=?', [one.conversationId]);
    const offline = new RemovalSweepJob(
        fresh((member) => {
            if (key(member) === key(one)) return Promise.reject(new Error('Unavailable'));
            return current(member);
        }),
    );
    now += 30 * 60000 - 1;
    expect(await offline.catchUpAll()).toEqual({ checked: 0, removed: 0, pending: 0 });
    now++;
    expect(await offline.catchUpAll()).toEqual({ checked: 4, removed: 3, pending: 0 });
    expect(await job.catchUpAll()).toEqual({ checked: 0, removed: 0, pending: 0 });
    expect(decrypt).not.toHaveBeenCalled();
    const records = await rows();
    for (const ref of [one, otherOrg, otherTenant]) {
        expect(records.find((row) => row.message_id === ref.messageId)).toMatchObject({
            notice: ref === otherTenant ? 'tasks' : 'access',
            payload: null,
            lineage: null,
            due: null,
        });
    }
    expect(await results.read(two)).toMatchObject({ answer: mark });
});

it('requires a safe nonnegative cutoff and a valid clock when resuming a pass', async () => {
    const start = { mode: 'all-due', cutoff: 0, after: 'entry-099' } as const;
    for (const invalid of [-1, 0.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1]) {
        await expect(job.catchUpAll({ ...start, cutoff: invalid })).rejects.toThrow(
            'Protected answer unavailable',
        );
        const restart = new RemovalSweepJob(fresh(current, 60, () => invalid));
        await expect(restart.catchUpAll(start)).rejects.toThrow('Protected answer unavailable');
    }
    expect(await job.catchUpAll(start)).toEqual({ checked: 0, removed: 0, pending: 0 });
});

it('restarts from the first due row after a clock setback invalidates a checkpoint', async () => {
    await insertEntries(101);
    now += 30 * 60000 + 1;
    const unavailable = new RemovalSweepJob(fresh(() => Promise.reject(new Error('Offline'))));
    const first = await unavailable.catchUpAll();
    expect(first.next).toEqual({ mode: 'all-due', cutoff: now, after: 'entry-099' });
    now--;
    grants.delete(key(one));
    await expect(job.catchUpAll(first.next)).rejects.toThrow('Protected answer unavailable');
    expect((await rows()).every((row) => row.payload !== null)).toBe(true);

    // The host drops the rejected checkpoint and starts over with the current clock.
    const retry = await job.catchUpAll();
    expect(retry).toEqual({
        checked: 100,
        removed: 100,
        pending: 0,
        next: { mode: 'all-due', cutoff: now, after: 'entry-099' },
    });
    expect(await job.catchUpAll(retry.next)).toEqual({ checked: 1, removed: 1, pending: 0 });
    expect((await rows()).every((row) => row.payload === null)).toBe(true);
}, 30000);

it('resumes across tenants past a failed authority and keeps the original due cutoff', async () => {
    await insertEntries(100);
    await (
        await results.begin(otherTenant)
    )(answer());
    now++;
    await (
        await results.begin(otherOrg)
    )(answer());
    now += 30 * 60000 - 1;
    const unavailable = new RemovalSweepJob(fresh(() => Promise.reject(new Error('Offline'))));
    const first = await unavailable.catchUpAll();
    expect(first).toMatchObject({ checked: 100, pending: 100, removed: 0 });
    expect(first.next).toEqual({ mode: 'all-due', cutoff: now, after: 'entry-099' });
    const cursor = JSON.parse(JSON.stringify(first.next));
    const restarted = new RemovalSweepJob(fresh());
    await expect(restarted.catchUp(one, cursor)).rejects.toThrow();
    for (const raw of ['null', '[]', '"invalid"']) {
        await expect(restarted.catchUpAll(JSON.parse(raw))).rejects.toThrow(
            'Protected answer unavailable',
        );
    }
    await expect(restarted.catchUpAll({ ...cursor, cutoff: null })).rejects.toThrow();
    await expect(restarted.catchUpAll({ ...cursor, mode: 'changed' })).rejects.toThrow();
    await expect(restarted.catchUpAll({ ...cursor, after: '' })).rejects.toThrow();
    await expect(restarted.catchUpAll({ ...cursor, cutoff: now + 1 })).rejects.toThrow();
    now++;
    grants.delete(key(otherTenant));
    grants.delete(key(otherOrg));
    expect(await restarted.catchUpAll(cursor)).toEqual({ checked: 1, removed: 1, pending: 0 });
    expect(await restarted.catchUpAll(cursor)).toEqual({ checked: 0, removed: 0, pending: 0 });
    expect(await results.read(otherTenant)).toEqual({
        handling: DISPLAY_ONLY_CONTEXT,
        removed: 'access',
    });
    const retry = await restarted.catchUpAll();
    expect(retry).toMatchObject({ checked: 100, removed: 0, pending: 0 });
    expect(await restarted.catchUpAll(retry.next)).toEqual({ checked: 1, removed: 1, pending: 0 });
    expect(await restarted.catchUpAll()).toEqual({ checked: 0, removed: 0, pending: 0 });
}, 30000);

it.each([5, 60])(
    'keeps the original review deadline after a slow positive check (%i minutes)',
    async (minutes) => {
        const half = minutes * 30000;
        await (
            await fresh(current, minutes).begin(one)
        )(answer());
        now += half;
        const startedAt = now;
        const slow = fresh(() => {
            const snapshot = structuredClone(rights());
            rights().grants = {};
            now += half - 1;
            return Promise.resolve(snapshot);
        }, minutes);
        expect(await slow.catchUpAll()).toEqual({ checked: 1, removed: 0, pending: 0 });
        const restarted = new RemovalSweepJob(fresh(current, minutes));
        expect(await restarted.catchUp(one)).toMatchObject({ checked: 0 });
        now = startedAt + half;
        expect(await restarted.catchUp(one)).toEqual({ checked: 1, removed: 1, pending: 0 });
        expect((await rows())[0]).toMatchObject({
            notice: 'tasks',
            payload: null,
            lineage: null,
            due: null,
        });
    },
);

it.each([-1, 1800000, 1800001])(
    'leaves a due check pending on clock rollback or a stale positive response (%i ms)',
    async (elapsed) => {
        await (
            await results.begin(one)
        )(answer());
        now += 1800000;
        const startedAt = now;
        const [before] = await rows();
        const slow = fresh(() => {
            now += elapsed;
            return Promise.resolve(structuredClone(rights()));
        });
        expect(await slow.catchUpAll()).toEqual({ checked: 1, removed: 0, pending: 1 });
        expect(await rows()).toEqual([before]);
        now = Math.max(startedAt, now);
        grants.clear();
        expect(await job.catchUpAll()).toEqual({ checked: 1, removed: 1, pending: 0 });
    },
);

it('honors confirmed removal even when the lookup outlasts the next check', async () => {
    await (
        await results.begin(one)
    )(answer());
    const slow = fresh(() => {
        now += 1800001;
        return Promise.resolve(null);
    });
    expect(await new RemovalSweepJob(slow).memberLeft(one)).toEqual({
        checked: 1,
        removed: 1,
        pending: 0,
    });
    expect((await rows())[0]).toMatchObject({ payload: null, lineage: null, due: null });
});

it.each(['retire', 'renew'])(
    'keeps the concurrent event update when a periodic check resumes (%s)',
    async (change) => {
        await (
            await results.begin(one)
        )(answer());
        now += 1800000;
        const started = signal();
        const resumed = signal();
        const decrypt = jest.spyOn(secrets, 'decryptValue');
        const slow = fresh(async () => {
            const snapshot = structuredClone(rights());
            started.resolve();
            await resumed.promise;
            return snapshot;
        });
        const pending = slow.catchUpAll();
        await started.promise;
        try {
            now += 1000;
            if (change === 'retire') grants.clear();
            expect(await job.sendChoicesChanged(one)).toEqual({
                checked: 1,
                removed: change === 'retire' ? 1 : 0,
                pending: 0,
            });
        } finally {
            resumed.resolve();
        }
        expect(await pending).toEqual({ checked: 1, removed: 0, pending: 0 });
        expect(decrypt).not.toHaveBeenCalled();
        now += 1799999;
        expect(await job.catchUpAll()).toMatchObject({ checked: 0 });
        now += 1;
        expect(await job.catchUpAll()).toMatchObject({ checked: change === 'retire' ? 0 : 1 });
    },
);

it('keeps an overdue row pending if a renewal leaves the old deadline in place', async () => {
    await (
        await results.begin(one)
    )(answer());
    now += 1800000;
    const before = await rows();
    const decrypt = jest.spyOn(secrets, 'decryptValue');
    await db.query(
        'CREATE TRIGGER skip_schedule BEFORE UPDATE OF due ON ever_si_chat_results WHEN NEW.notice IS NULL BEGIN SELECT RAISE(IGNORE); END',
    );
    expect(await job.catchUpAll()).toEqual({ checked: 1, removed: 0, pending: 1 });
    expect(await rows()).toEqual(before);
    grants.delete(key(one));
    expect(await fresh().catchUpAll()).toEqual({ checked: 1, removed: 1, pending: 0 });
    expect(decrypt).not.toHaveBeenCalled();
});

it.each([
    { name: 'due at the cutoff', offset: 0, elapsed: 0, pending: 1 },
    { name: 'due at the reread', offset: 1, elapsed: 1, pending: 1 },
    { name: 'clock rollback', offset: 1, elapsed: -1, pending: 1 },
    { name: 'invalid clock', offset: 1, elapsed: NaN, pending: 1 },
    { name: 'expired review', offset: 1800001, elapsed: 1800000, pending: 1 },
    { name: 'outside the window', offset: 1800001, elapsed: 0, pending: 1 },
    { name: 'malformed', offset: 'xxxxxxxxxxxxxxxx', elapsed: 0, pending: 1 },
    { name: 'unsafe integer', offset: '9007199254740992', elapsed: 0, pending: 1 },
    { name: 'noncanonical', offset: String(Date.UTC(2026, 11, 21) + 1), elapsed: 0, pending: 1 },
    { name: 'still current', offset: 2, elapsed: 1, pending: 0 },
    { name: 'full half-window', offset: 1800001, elapsed: 1, pending: 0 },
])(
    'checks a competing repair of a missing deadline ($name)',
    async ({ offset, elapsed, pending }) => {
        await (
            await results.begin(one)
        )(answer());
        const decrypt = jest.spyOn(secrets, 'decryptValue');
        await db.query('UPDATE ever_si_chat_results SET due=NULL WHERE message_id=?', [
            one.messageId,
        ]);
        const due = typeof offset === 'number' ? String(now + offset).padStart(16, '0') : offset;
        // The event scan starts and attempts its update at the same instant.
        // Time advances while the update loses to a different writer.
        const ticks = [now, now];
        const competing = fresh(
            async (member) => {
                await db.query('UPDATE ever_si_chat_results SET due=? WHERE message_id=?', [
                    due,
                    one.messageId,
                ]);
                return current(member);
            },
            60,
            () => ticks.shift() ?? now + elapsed,
        );
        expect(await new RemovalSweepJob(competing).sendChoicesChanged(one)).toEqual({
            checked: 1,
            removed: 0,
            pending,
        });
        expect((await rows())[0]).toMatchObject({ due, notice: null });
        grants.delete(key(one));
        expect(await job.memberLeft(one)).toEqual({ checked: 1, removed: 1, pending: 0 });
        expect(decrypt).not.toHaveBeenCalled();
    },
);
