import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { WorkSiRelease } from '../entities/work-si-release.entity';
import { WorkSiTraining } from '../entities/work-si-training.entity';
import { digest, SiteRegistry } from './bindings';
import { signature } from './evidence';
import { ReleaseStore } from './store';
import { Training } from './training';
import { trainingProgress as progress } from './training-progress';
import { nowSeconds, TrainingRegistry } from './training-policy';

jest.mock('./training-progress', () => ({
    trainingProgress: jest.fn(() => Promise.resolve(undefined)),
}));

const original = { id: 'demo', userId: 'owner', tenantId: 'tenant', organizationId: 'org' };
const endpoint = 'https://api.example.com/api/work-si/ask';
const source = { slug: 'clock', title: 'Clock', description: 'Tracks time.' };
const sourceRef = digest(source);
const secret = () => randomBytes(32).toString('hex');

function assignment(work: typeof original, name: string, policyEpoch: number) {
    return {
        workId: work.id,
        userId: work.userId,
        tenantId: work.tenantId,
        organizationId: work.organizationId,
        origin: 'https://' + name + '.example.com',
        endpoint,
        profiles: [
            {
                id: 'pilot',
                label: 'Pilot',
                gateway: 'https://model.example.com',
                tokenEnv: 'WORK_SI_TOKEN_PILOT',
                workPolicy: { payer: 'workspace', schemas: ['directory-answer-v1'] },
            },
        ],
        payer: 'workspace',
        limit: 5,
        epoch: policyEpoch,
        training: {
            tokenEnv: 'WORK_SI_TRAINING_TOKEN_' + name.toUpperCase(),
            expiresAt: nowSeconds() + 3600,
            policyEpoch,
            licenses: [{ sourceRef, rightsRef: 'license1' }],
        },
    };
}

describe('Work training material', () => {
    let db: DataSource;

    beforeEach(async () => {
        jest.mocked(progress).mockClear();
        db = await new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [WorkSiRelease, WorkSiTraining],
            synchronize: true,
        }).initialize();
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await db.destroy();
    });

    function setup(change: Partial<typeof original>, epoch = 2, policyEpoch = 2) {
        const next = { ...original, ...change };
        const before = assignment(original, 'before', 1);
        const after = { ...assignment(next, 'after', policyEpoch), epoch };
        const env = {
            WORK_SI_ENABLED: 'true',
            WORK_SI_TRAINING_ENABLED: 'true',
            WORK_SI_SIGNING_KEY: secret(),
            WORK_SI_TRAINING_TOKEN_BEFORE: secret(),
            WORK_SI_TRAINING_TOKEN_AFTER: secret(),
            WORK_SI_PUBLIC_BINDINGS: JSON.stringify([before, after]),
        };
        const configCache = { aiChat: { enabled: true, connection: 'work-si', endpoint } };
        let work: typeof original & { configCache: typeof configCache; pausedAt?: Date } = {
            ...original,
            configCache,
        };
        const load = jest.fn(async () => ({ ...work }));
        const registry = new SiteRegistry(env);
        const store = new ReleaseStore(db);
        const client = new Training(registry, store, load, new TrainingRegistry(env));
        const preview = () => client.preview(work);
        const publish = async (revision: number) => {
            const binding = registry.resolve(work)!;
            await store.publish(binding, env.WORK_SI_SIGNING_KEY, revision, {
                id: randomUUID(),
                scope: binding.scope,
                operation: 'op',
                approvedBy: work.userId,
                profile: 'pilot',
                deployment: 'isolated',
                activatedAt: new Date().toISOString(),
                sources: [source],
            });
        };
        const decide = async (action: 'approve' | 'withdraw', reviewed?: string) => {
            const { digest, revision } = await preview();
            const input =
                action === 'approve'
                    ? { digest: reviewed ?? digest, sourceRefs: [sourceRef], confirmRights: true }
                    : {};
            return client.decide(
                work,
                work.userId,
                { action, revision, ...input },
                async () => undefined,
            );
        };
        const read = (token: string, consentRef: string) =>
            client.material('Bearer ' + token, { workId: original.id, consentRef });
        return {
            env,
            load,
            store,
            preview,
            ownerView: () => client.ownerView(work, work.userId),
            pause: () => {
                work = { ...work, pausedAt: new Date() };
            },
            publish,
            decide,
            read,
            transfer: () => {
                work = { ...next, configCache };
            },
            restore: () => {
                work = { ...original, configCache };
            },
        };
    }

    it.each([{ userId: 'other' }, { tenantId: 'new' }, { organizationId: 'other' }])(
        'requires a current credential and new owner approval after a change to %j',
        async (delta) => {
            const t = setup(delta);
            const oldToken = t.env.WORK_SI_TRAINING_TOKEN_BEFORE;
            const newToken = t.env.WORK_SI_TRAINING_TOKEN_AFTER;
            await t.publish(0);
            const first = (await t.decide('approve')).approval!.consentRef;
            expect((await t.read(oldToken, first)).examples).toHaveLength(1);
            t.transfer();
            await expect(t.read(oldToken, first)).rejects.toMatchObject({ status: 404 });
            await t.publish(1);
            expect((await t.preview()).approval).toBeUndefined();
            const current = (await t.decide('approve')).approval!.consentRef;
            expect(current).not.toBe(first);
            await expect(t.read(newToken, first)).rejects.toMatchObject({ status: 404 });
            await expect(t.read(oldToken, current)).rejects.toMatchObject({ status: 404 });
            expect(await t.read(newToken, current)).toMatchObject({
                policyEpoch: 2,
                consentRef: current,
            });
            await t.decide('withdraw');
            await expect(t.read(newToken, current)).rejects.toMatchObject({ status: 404 });
            t.restore();
            await t.publish(2);
            await expect(t.decide('approve')).rejects.toMatchObject({ status: 409 });
        },
    );

    it.each([
        [1, 2],
        [2, 1],
    ])('rejects a transfer with stale epochs %i and %i', async (epoch, policy) => {
        const t = setup({ userId: 'other' }, epoch, policy);
        await t.publish(0);
        await t.decide('approve');
        t.transfer();
        await t.publish(1);
        await expect(t.decide('approve')).rejects.toMatchObject({ status: 409 });
    });

    it('lets the same owner approve again when only the ownership epoch advanced', async () => {
        const t = setup({ userId: 'other' }, 3, 2);
        t.transfer();
        await t.publish(0);
        await t.decide('approve');
        const key = t.env.WORK_SI_SIGNING_KEY;
        const receipts = t.store.training;
        const { decision, revision } = await receipts.latest(original.id, key);
        if (!decision?.generation) throw new Error('Expected a signed ownership generation');
        const generation = { ...decision.generation, ownershipEpoch: 2 };
        await receipts.append(original.id, key, revision, { ...decision, generation });
        expect((await t.preview()).approval).toBeUndefined();
        const renewed = (await t.decide('approve')).approval!;
        const token = t.env.WORK_SI_TRAINING_TOKEN_AFTER;
        expect((await t.read(token, renewed.consentRef)).examples).toHaveLength(1);
    });

    async function legacy(t: ReturnType<typeof setup>) {
        const old = {
            actor: original.userId,
            recordedAt: nowSeconds(),
            digest: (await t.preview()).digest,
            approval: {
                consentRef: randomUUID(),
                expiresAt: nowSeconds() + 1200,
                sourceRefs: [sourceRef],
            },
        };
        const mac = signature(t.env.WORK_SI_SIGNING_KEY, [
            'work-si-training-v1',
            original.id,
            1,
            old,
        ]);
        const receipts = db.getRepository(WorkSiTraining);
        await receipts.insert({
            workId: original.id,
            revision: 1,
            receipt: JSON.stringify({ decision: old, mac }),
        });
        return old;
    }

    it('lets the owner withdraw a signed legacy decision without releasing its material', async () => {
        const t = setup({ userId: 'other' });
        await t.publish(0);
        const old = await legacy(t);
        const receipts = db.getRepository(WorkSiTraining);
        expect((await t.preview()).approval).toEqual(old.approval);
        const token = t.env.WORK_SI_TRAINING_TOKEN_BEFORE;
        await expect(t.read(token, old.approval.consentRef)).rejects.toMatchObject({ status: 404 });
        await t.decide('withdraw');
        const renewed = (await t.decide('approve')).approval!;
        expect((await t.read(token, renewed.consentRef)).examples).toHaveLength(1);
        const key = { workId: original.id, revision: 3 };
        const receipt = JSON.parse((await receipts.findOneByOrFail(key)).receipt);
        receipt.decision.generation.ownershipEpoch++;
        await receipts.update(key, { receipt: JSON.stringify(receipt) });
        await expect(t.read(token, renewed.consentRef)).rejects.toMatchObject({ status: 503 });
    });

    it.each([
        { ownershipEpoch: 2 },
        { policyEpoch: 2 },
        { ownerScopeDigest: digest(['different']) },
    ])('refuses a correctly signed decision for another generation %j', async (change) => {
        const t = setup({ userId: 'other' });
        await t.publish(0);
        const first = await t.decide('approve');
        const consentRef = first.approval!.consentRef;
        const token = t.env.WORK_SI_TRAINING_TOKEN_BEFORE;
        const key = t.env.WORK_SI_SIGNING_KEY;
        const receipts = t.store.training;
        const { decision, revision } = await receipts.latest(original.id, key);
        if (!decision?.generation) throw new Error('Expected a signed ownership generation');
        expect((await t.read(token, consentRef)).examples).toHaveLength(1);
        expect((await t.ownerView()).approval?.consentRef).toBe(consentRef);
        expect(progress).toHaveBeenCalledTimes(1);
        const signed = { ...decision, generation: { ...decision.generation, ...change } };
        await receipts.append(original.id, key, revision, signed);
        await expect(receipts.latest(original.id, key)).resolves.toEqual({
            decision: signed,
            revision: revision + 1,
        });
        expect((await t.preview()).digest).toBe(first.digest);
        expect((await t.preview()).approval).toBeUndefined();
        expect((await t.ownerView()).approval).toBeUndefined();
        expect(progress).toHaveBeenCalledTimes(1);
        await expect(t.read(token, consentRef)).rejects.toMatchObject({ status: 404 });
        await expect(t.decide('approve')).rejects.toMatchObject({ status: 409 });
    });

    it.each([{ userId: 'next' }, { organizationId: 'next' }, { tenantId: 'next' }])(
        'requires a fresh review after a legacy owner scope changes %j',
        async (delta) => {
            const t = setup(delta);
            await t.publish(0);
            const old = await legacy(t);
            const before = t.env.WORK_SI_TRAINING_TOKEN_BEFORE;
            const after = t.env.WORK_SI_TRAINING_TOKEN_AFTER;
            expect((await t.ownerView()).approval).toEqual(old.approval);
            await expect(t.read(before, old.approval.consentRef)).rejects.toMatchObject({
                status: 404,
            });
            t.transfer();
            await t.publish(1);
            const current = await t.ownerView();
            expect(current.digest).not.toBe(old.digest);
            expect(current.approval).toBeUndefined();
            expect(progress).not.toHaveBeenCalled();
            await expect(t.decide('withdraw')).rejects.toMatchObject({ status: 409 });
            await expect(t.decide('approve', old.digest)).rejects.toMatchObject({ status: 409 });
            for (const token of [before, after]) {
                await expect(t.read(token, old.approval.consentRef)).rejects.toMatchObject({
                    status: 404,
                });
            }
            const renewed = (await t.decide('approve')).approval!;
            expect(renewed.consentRef).not.toBe(old.approval.consentRef);
            await expect(t.read(before, renewed.consentRef)).rejects.toMatchObject({ status: 404 });
            expect((await t.read(after, renewed.consentRef)).examples).toHaveLength(1);
        },
    );

    it('rechecks a withdrawal before the final material read', async () => {
        const t = setup({ userId: 'next' });
        await t.publish(0);
        const first = (await t.decide('approve')).approval!;
        const token = t.env.WORK_SI_TRAINING_TOKEN_BEFORE;
        const latest = t.store.training.latest.bind(t.store.training);
        jest.spyOn(t.store.training, 'latest').mockImplementationOnce(async (id, key) => {
            const signed = await latest(id, key);
            await t.decide('withdraw');
            return signed;
        });
        await expect(t.read(token, first.consentRef)).rejects.toMatchObject({ status: 404 });
        expect((await t.ownerView()).approval).toBeUndefined();
    });

    it.each(['transfer', 'rotation', 'disable', 'pause'])(
        'rejects a late %s during approval verification',
        async (action) => {
            const t = setup({ userId: 'next' });
            await t.publish(0);
            const first = (await t.decide('approve')).approval!.consentRef;
            const token = t.env.WORK_SI_TRAINING_TOKEN_BEFORE;
            t.load.mockClear();
            await expect(t.read(secret(), first)).rejects.toMatchObject({ status: 404 });
            expect(t.load).not.toHaveBeenCalled();
            const latest = t.store.training.latest.bind(t.store.training);
            let calls = 0;
            jest.spyOn(t.store.training, 'latest').mockImplementation(async (id, key) => {
                const row = await latest(id, key);
                if (++calls === 2) {
                    if (action === 'transfer') t.transfer();
                    if (action === 'pause') t.pause();
                    if (action === 'rotation') t.env.WORK_SI_TRAINING_TOKEN_BEFORE = secret();
                    if (action === 'disable') t.env.WORK_SI_TRAINING_ENABLED = 'false';
                }
                return row;
            });
            await expect(t.read(token, first)).rejects.toMatchObject({ status: 404 });
            expect(calls).toBe(2);
        },
    );
});
