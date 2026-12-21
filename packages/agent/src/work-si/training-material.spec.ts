import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { WorkSiRelease } from '../entities/work-si-release.entity';
import { WorkSiTraining } from '../entities/work-si-training.entity';
import { digest, SiteRegistry } from './bindings';
import { signature } from './evidence';
import { ReleaseStore } from './store';
import { Training } from './training';
import { nowSeconds, TrainingRegistry } from './training-policy';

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
        db = await new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [WorkSiRelease, WorkSiTraining],
            synchronize: true,
        }).initialize();
    });

    afterEach(async () => {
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
        let work = { ...original, configCache };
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
        const decide = async (action: 'approve' | 'withdraw') => {
            const { digest, revision } = await preview();
            const input =
                action === 'approve'
                    ? { digest, sourceRefs: [sourceRef], confirmRights: true }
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

    it('lets the owner withdraw a signed legacy decision without releasing its material', async () => {
        const t = setup({ userId: 'other' });
        await t.publish(0);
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

    it.each(['transfer', 'rotation', 'disable'])(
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
