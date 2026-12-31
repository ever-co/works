import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import { PluginSecretEncService } from '@ever-works/agent/plugins';
import { DISPLAY_ONLY_CONTEXT } from '@ever-works/contracts';
import {
    incomingAuthority,
    type IncomingAuthoritySource,
    type IncomingBinding,
} from './incoming-authority';
import { RemovalSweepJob } from './jobs/removal-sweep.job';
import { ProtectedResults } from './protected-results';
import {
    answer,
    key,
    mark,
    one,
    otherOrg,
    otherTenant,
    seedResults,
    signal,
    two,
} from './protected-results.helper-spec';
import type { ChatMember } from './result-policy';

const member = { tenantId: one.tenantId, organizationId: one.organizationId, userId: one.userId };
const identity = (scope: ChatMember = member): IncomingBinding => ({
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    userId: scope.userId,
    memberId: 'membership',
    link: 'platform-link',
    everOrgId: 'platform-org',
    tieEpoch: 5,
    membershipEpoch: 8,
    sendChoicesVersion: 'saved',
});
const choices = { projects: null, tasks: 4, documents: 2, messages: null, employees: null };
const encoded = (fields: object = {}) =>
    JSON.stringify({ ...identity(), grants: choices, ...fields });
const source = (read: IncomingAuthoritySource['committedIncoming']): IncomingAuthoritySource => ({
    currentBinding: (scope) => Promise.resolve(identity(scope)),
    committedIncoming: read,
});
const unavailable = 'Protected answer unavailable';
const failedIncoming = [
    {
        fault: 'synchronous failure',
        read: () => {
            throw new Error(mark);
        },
    },
    { fault: 'rejected read', read: () => Promise.reject(new Error(mark)) },
    { fault: 'malformed response', read: () => Promise.resolve('{') },
    { fault: 'partial choices', read: () => Promise.resolve(encoded({ grants: { tasks: null } })) },
    {
        fault: 'stale version',
        read: () => Promise.resolve(encoded({ sendChoicesVersion: 'prior' })),
    },
    { fault: 'oversized response', read: () => Promise.resolve('x'.repeat(1537)) },
] satisfies { fault: string; read: IncomingAuthoritySource['committedIncoming'] }[];

function duringLookup(
    read: IncomingAuthoritySource['committedIncoming'],
    last: IncomingAuthoritySource['currentBinding'],
): IncomingAuthoritySource {
    let checking = false;
    return {
        currentBinding: (scope) => (checking ? last(scope) : Promise.resolve(identity(scope))),
        committedIncoming: (scope, limit) => {
            checking = true;
            return read(scope, limit);
        },
    };
}

it('requires a complete inbound grant set, independent member binding and committed version', async () => {
    const checked = incomingAuthority(source(() => Promise.resolve(encoded())));
    expect(await checked(member)).toEqual({
        ...member,
        tieEpoch: 5,
        membershipEpoch: 8,
        sendChoicesVersion: 'saved',
        grants: { tasks: 4, documents: 2 },
    });
    for (const raw of [
        '',
        'null',
        '[1]',
        '{"grants":{}}',
        encoded({ userId: 'other' }),
        encoded({ tenantId: 'other' }),
        encoded({ organizationId: 'other' }),
        encoded({ memberId: 'other' }),
        encoded({ link: 'other' }),
        encoded({ everOrgId: 'other' }),
        encoded({ tieEpoch: 6 }),
        encoded({ membershipEpoch: 9 }),
        encoded({ sendChoicesVersion: 'draft' }),
        encoded({ grants: { tasks: 4 } }),
        encoded({ grants: { ...choices, other: 1 } }),
        encoded({ grants: { ...choices, tasks: 'held' } }),
        encoded({ grants: { ...choices, tasks: false } }),
        encoded({ grants: { ...choices, tasks: 0 } }),
        encoded({ grants: { ...choices, tasks: 1.5 } }),
        encoded({ grants: { ...choices, tasks: Number.MAX_SAFE_INTEGER + 1 } }),
        encoded({ draft: true }),
        encoded().replace('"tasks":4', '"tasks":null,"tasks":4'),
        JSON.stringify({ workId: 'outbound', itemSlug: 'public', roles: ['member'] }),
        JSON.stringify({
            answer: 'synthetic',
            evidence: [{ recordId: 'entry', source: 'tasks', observedAt: 1 }],
        }),
    ])
        await expect(incomingAuthority(source(() => Promise.resolve(raw)))(member)).rejects.toThrow(
            unavailable,
        );
});

it('bounds input before parsing or constructing grants, including multi-byte data', async () => {
    const parse = jest.spyOn(JSON, 'parse');
    try {
        const failed = [];
        const limits: number[] = [];
        const scopes: ChatMember[] = [];
        for (const { ref, raw } of [
            { ref: two, raw: 'x'.repeat(1537) },
            { ref: otherOrg, raw: '\u00e9'.repeat(769) },
            { ref: otherTenant, raw: JSON.stringify({ grants: new Array(4097).fill(null) }) },
        ]) {
            const resolve = incomingAuthority(
                source((scope, max) => {
                    scopes.push({ ...scope });
                    limits.push(max);
                    return Promise.resolve(raw);
                }),
            );
            failed.push(await resolve(ref).catch(() => true));
        }
        expect(scopes).toStrictEqual([
            { ...member, userId: two.userId },
            { ...member, organizationId: otherOrg.organizationId },
            { ...member, tenantId: otherTenant.tenantId },
        ]);
        expect(limits).toEqual([1536, 1536, 1536]);
        expect(failed).toEqual([true, true, true]);
        expect(parse).not.toHaveBeenCalled();
    } finally {
        parse.mockRestore();
    }
});

it('accepts a complete maximum-length scope and all supported epochs', async () => {
    const local = {
        tenantId: 'a'.repeat(64),
        organizationId: 'b'.repeat(64),
        userId: 'c'.repeat(64),
    };
    const max = Number.MAX_SAFE_INTEGER;
    const binding = {
        ...identity(local),
        memberId: 'd'.repeat(160),
        link: 'e'.repeat(160),
        everOrgId: 'f'.repeat(160),
        tieEpoch: max,
        membershipEpoch: max,
        sendChoicesVersion: 'g'.repeat(40),
    };
    const grants = { projects: max, tasks: max, documents: max, messages: max, employees: max };
    const read = incomingAuthority({
        currentBinding: () => Promise.resolve(structuredClone(binding)),
        committedIncoming: () => Promise.resolve(JSON.stringify({ ...binding, grants })),
    });
    expect(await read(local)).toMatchObject({ ...local, grants });
});

it('never accepts a changed binding during the lookup or invokes getter-backed fields', async () => {
    for (const field of Object.keys(identity())) {
        const get = jest.fn();
        const hidden = Object.defineProperty(identity(), field, { get });
        const resolve = incomingAuthority({
            ...source(() => Promise.resolve(encoded())),
            currentBinding: () => Promise.resolve(hidden),
        });
        await expect(resolve(member)).rejects.toThrow(unavailable);
        expect(get).not.toHaveBeenCalled();
        const live = identity();
        const raced = incomingAuthority({
            ...source(() => {
                Object.assign(live, { [field]: field.endsWith('Epoch') ? 42 : 'changed' });
                return Promise.resolve(encoded());
            }),
            currentBinding: () => Promise.resolve(live),
        });
        await expect(raced(member)).rejects.toThrow(unavailable);
    }
    let revoked = false;
    const race = incomingAuthority({
        ...source(() => {
            revoked = true;
            return Promise.resolve(encoded());
        }),
        currentBinding: () => Promise.resolve(revoked ? null : identity()),
    });
    expect(await race(member)).toBeNull();
});

describe('optional cancellation', () => {
    it('keeps unsignalled call arity and forwards the exact signal after the byte limit', async () => {
        const calls: unknown[][] = [];
        const resolve = incomingAuthority({
            currentBinding: (...args) => {
                calls.push(args);
                return Promise.resolve(identity(args[0]));
            },
            committedIncoming: (...args) => {
                calls.push(args);
                return Promise.resolve(encoded());
            },
        });
        const { signal: active } = new AbortController();
        const original = await resolve(member);
        expect(await resolve(member, active)).toEqual(original);
        expect(calls).toStrictEqual([
            [member],
            [member, 1536],
            [member],
            [member, active],
            [member, 1536, active],
            [member, active],
        ]);
        for (const args of calls.slice(3)) expect(args.at(-1)).toBe(active);
    });

    it('does not contact either reader after cancellation', async () => {
        const controller = new AbortController();
        controller.abort(new Error(mark));
        const read = jest.fn(() => Promise.reject(new Error(mark)));
        const resolve = incomingAuthority({ currentBinding: read, committedIncoming: read });
        await expect(resolve(member, controller.signal)).rejects.toThrow(new Error(unavailable));
        expect(read).not.toHaveBeenCalled();
    });

    it.each([
        { stage: 'first binding', stop: 1, reply: 'lost' },
        { stage: 'first binding', stop: 1, reply: 'active' },
        { stage: 'projection', stop: 2, reply: 'active' },
        { stage: 'projection', stop: 2, reply: 'rejected' },
        { stage: 'last binding', stop: 3, reply: 'lost' },
        { stage: 'last binding', stop: 3, reply: 'active' },
    ])('ignores a late $reply response from the $stage', async ({ stop, reply }) => {
        const controller = new AbortController();
        const entered = signal();
        const resume = signal();
        let reads = 0;
        const pause = async () => {
            if (++reads !== stop) return;
            entered.resolve();
            await resume.promise;
            if (reply === 'rejected') throw new Error(mark);
        };
        const resolve = incomingAuthority({
            currentBinding: async () => {
                await pause();
                return reads === stop && reply === 'lost' ? null : identity();
            },
            committedIncoming: async () => {
                await pause();
                return encoded();
            },
        });
        const decision = resolve(member, controller.signal);
        await entered.promise;
        controller.abort(new Error(mark));
        resume.resolve();
        await expect(decision).rejects.toThrow(new Error(unavailable));
        await expect(decision).rejects.not.toHaveProperty('cause');
        expect(reads).toBe(stop);
    });

    it('does not start the last binding read if cancellation lands after the projection', async () => {
        const entered = signal();
        const controller = new AbortController();
        const binding = jest.fn(() => Promise.resolve(identity()));
        let deliver!: (projection: string) => void;
        const projection = new Promise<string>((resolve) => {
            deliver = resolve;
        });
        const resolve = incomingAuthority({
            currentBinding: binding,
            committedIncoming: () => {
                entered.resolve();
                return projection;
            },
        });
        const decision = resolve(member, controller.signal);
        await entered.promise;
        // The projection resumes first. Abort before its caller can request a final binding.
        deliver(encoded());
        queueMicrotask(() => controller.abort(new Error(mark)));
        await expect(decision).rejects.toThrow(new Error(unavailable));
        expect(binding).toHaveBeenCalledTimes(1);
    });

    it('still checks for independent loss on an uncancelled projection failure', async () => {
        const last = jest.fn(() => Promise.resolve(null));
        const resolve = incomingAuthority(
            duringLookup(() => Promise.reject(new Error(mark)), last),
        );
        expect(await resolve(member, new AbortController().signal)).toBeNull();
        expect(last).toHaveBeenCalledTimes(1);
    });
});

describe('retained answer lifecycle', () => {
    const settings = process.env;
    let db: DataSource;
    let now = 0;
    const enabled = { EVER_WORKS_SI_CHAT_ENABLED: 'true' };
    const start = (provider: IncomingAuthoritySource) => {
        const store = ProtectedResults.create(
            db,
            new PluginSecretEncService(),
            incomingAuthority(provider),
            enabled,
            () => now,
        );
        if (!store) throw new Error('Expected enabled test store');
        return store;
    };
    const rows = () => db.query('select * from ever_si_chat_results order by message_id');
    beforeEach(async () => {
        process.env = {
            ...settings,
            PLUGIN_SECRET_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
        };
        db = await new DataSource({ type: 'better-sqlite3', database: ':memory:' }).initialize();
        await seedResults(db);
        now = Date.UTC(2026, 11, 28);
    });
    afterEach(async () => {
        process.env = settings;
        if (db.isInitialized) await db.destroy();
    });
    it('keeps the original row pending when a cancelled binding reports loss', async () => {
        const active = source(() => Promise.resolve(encoded()));
        await (
            await start(active).begin(one)
        )(answer());
        const before = await rows();
        const controller = new AbortController();
        const resolve = incomingAuthority({
            ...active,
            currentBinding: () => {
                controller.abort(new Error(mark));
                return Promise.resolve(null);
            },
        });
        const storage = ProtectedResults.create(
            db,
            new PluginSecretEncService(),
            (scope) => resolve(scope, controller.signal),
            enabled,
            () => now,
        );
        if (!storage) throw new Error('Expected enabled test store');
        expect(await new RemovalSweepJob(storage).memberLeft(member)).toEqual({
            checked: 1,
            pending: 1,
            removed: 0,
        });
        expect(await rows()).toEqual(before);
    });

    it('does not contact an issuer on construction or opt-out', () => {
        const read = jest.fn();
        const resolve = incomingAuthority({ currentBinding: read, committedIncoming: read });
        expect(
            ProtectedResults.create(db, new PluginSecretEncService(), resolve, {}),
        ).toBeUndefined();
        expect(read).not.toHaveBeenCalled();
    });
    it.each(failedIncoming)('honors independent confirmed loss ($fault)', async ({ read }) => {
        const active = source(() => Promise.resolve(encoded()));
        await (
            await start(active).begin(one)
        )(answer());
        const last = jest.fn(() => Promise.resolve(null));
        const sweep = new RemovalSweepJob(start(duringLookup(read, last)));
        expect(await sweep.memberLeft(member)).toEqual({ checked: 1, pending: 0, removed: 1 });
        expect(await sweep.memberLeft(member)).toEqual({ checked: 0, pending: 0, removed: 0 });
        expect(last).toHaveBeenCalledTimes(1);
        expect(last).toHaveBeenCalledWith(member);
        expect(await rows()).toMatchObject([
            { notice: 'access', payload: null, lineage: null, due: null },
        ]);
        expect(await start(active).read(one)).toEqual({
            handling: DISPLAY_ONLY_CONTEXT,
            removed: 'access',
        });
    });

    it.each(failedIncoming)(
        'leaves uncertain and changed bindings untouched ($fault)',
        async ({ read }) => {
            const active = source(() => Promise.resolve(encoded()));
            await (
                await start(active).begin(one)
            )(answer());
            const before = await rows();
            const ambiguous: IncomingAuthoritySource['currentBinding'][] = [
                () => Promise.resolve(identity()),
                () => Promise.resolve({ ...identity(), membershipEpoch: 9 }),
                () => Promise.resolve({ ...identity(), tieEpoch: 6 }),
                () => Promise.resolve({ ...identity(), organizationId: otherOrg.organizationId }),
                () => Promise.resolve({ ...identity(), sendChoicesVersion: 'next' }),
                () => Promise.reject(new Error(mark)),
            ];
            for (const last of ambiguous) {
                const retry = () => start(duringLookup(read, last));
                await expect(retry().read(one)).rejects.toThrow(unavailable);
                expect(await new RemovalSweepJob(retry()).memberLeft(member)).toEqual({
                    checked: 1,
                    pending: 1,
                    removed: 0,
                });
                expect(await rows()).toEqual(before);
            }
            expect(await start(active).read(one)).toMatchObject({ answer: mark });
        },
    );

    it('keeps only the used epochs, preserves sealed data on an outage, retries and retires once', async () => {
        const live = identity();
        let grants: Record<string, number | null> = { ...choices, employees: 3 };
        const host: IncomingAuthoritySource = {
            currentBinding: () => Promise.resolve(live),
            committedIncoming: () => Promise.resolve(JSON.stringify({ ...live, grants })),
        };
        await (
            await start(host).begin(one)
        )(answer());
        const before = await rows();
        expect(JSON.parse(before[0].lineage)).toEqual({
            ...member,
            tieEpoch: 5,
            membershipEpoch: 8,
            sendChoicesVersion: 'saved',
            grants: { tasks: 4, documents: 2 },
        });
        expect(JSON.stringify(before)).not.toContain(mark);
        const offline = start({
            ...host,
            committedIncoming: () => Promise.reject(new Error(mark)),
        });
        await expect(offline.read(one)).rejects.toThrow(unavailable);
        now += 30 * 60000;
        expect(await new RemovalSweepJob(offline).catchUp(member)).toEqual({
            checked: 1,
            pending: 1,
            removed: 0,
        });
        grants = { tasks: null };
        expect(await new RemovalSweepJob(start(host)).sendChoicesChanged(member)).toEqual({
            checked: 1,
            pending: 1,
            removed: 0,
        });
        expect(await rows()).toEqual(before);
        live.sendChoicesVersion = 'next';
        grants = { ...choices, employees: null };
        expect(await start(host).read(one)).toMatchObject({ answer: mark });
        grants.tasks = null;
        const changed = new RemovalSweepJob(start(host));
        expect(await changed.sendChoicesChanged(member)).toEqual({
            checked: 1,
            pending: 0,
            removed: 1,
        });
        grants.tasks = 11;
        expect(await new RemovalSweepJob(start(host)).sendChoicesChanged(member)).toEqual({
            checked: 0,
            pending: 0,
            removed: 0,
        });
        expect(await start(host).read(one)).toEqual({
            handling: DISPLAY_ONLY_CONTEXT,
            removed: 'tasks',
        });
        expect(await rows()).toMatchObject([
            { notice: 'tasks', lineage: null, payload: null, due: null },
        ]);
    });
    it('never saves a generation after its confirmed entitlement has ended', async () => {
        let issued = true;
        const host = source(() =>
            Promise.resolve(
                encoded({
                    grants: issued ? choices : { ...choices, tasks: null, documents: null },
                }),
            ),
        );
        const save = await start(host).begin(one);
        issued = false;
        await expect(save(answer())).rejects.toThrow(unavailable);
        expect(await rows()).toEqual([]);
    });
    it.each(['member', 'tie', 'grant'])(
        'checks %s continuity after reinstatement without an event',
        async (change) => {
            const live = identity();
            const grants = { ...choices };
            const host: IncomingAuthoritySource = {
                currentBinding: () => Promise.resolve(live),
                committedIncoming: () => Promise.resolve(JSON.stringify({ ...live, grants })),
            };
            await (
                await start(host).begin(one)
            )(answer());
            if (change === 'member') live.membershipEpoch = 1;
            if (change === 'tie') live.tieEpoch = 2;
            if (change === 'grant') grants.tasks = 3;
            const notice = change === 'grant' ? 'tasks' : 'access';
            expect(await start(host).read(one)).toEqual({
                handling: DISPLAY_ONLY_CONTEXT,
                removed: notice,
            });
            expect(await rows()).toMatchObject([
                { notice, lineage: null, payload: null, due: null },
            ]);
        },
    );
    it('rechecks each scoped row and isolates neighboring members, organizations and tenants', async () => {
        const stopped = new Set<string>();
        const host: IncomingAuthoritySource = {
            currentBinding: (scope) =>
                Promise.resolve(stopped.has(key(scope)) ? null : identity(scope)),
            committedIncoming: (scope) =>
                Promise.resolve(JSON.stringify({ ...identity(scope), grants: choices })),
        };
        for (const ref of [one, two, otherOrg, otherTenant])
            await (
                await start(host).begin(ref)
            )(answer());
        stopped.add(key(one));
        expect(await new RemovalSweepJob(start(host)).memberLeft(member)).toEqual({
            checked: 1,
            pending: 0,
            removed: 1,
        });
        expect(await start(host).read(two)).toMatchObject({ answer: mark });
        stopped.add(key(two));
        expect(await new RemovalSweepJob(start(host)).tieEnded(member)).toEqual({
            checked: 1,
            pending: 0,
            removed: 1,
        });
        for (const ref of [otherOrg, otherTenant])
            expect(await start(host).read(ref)).toMatchObject({ answer: mark });
    });
});
