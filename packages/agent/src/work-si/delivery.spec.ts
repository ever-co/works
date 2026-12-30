import 'reflect-metadata';
import { DataSource, EntitySchema } from 'typeorm';
import { WorkRepository } from '../database/repositories/work.repository';
import { WorkMemberRepository } from '../database/repositories/work-member.repository';
import type { User } from '../entities/user.entity';
import type { Work } from '../entities/work.entity';
import { WorkMember } from '../entities/work-member.entity';
import type { DataGeneratorService } from '../generators/data-generator/data-generator.service';
import { WorkOwnershipService } from '../services/work-ownership.service';
import { WorkSiRelease } from '../entities/work-si-release.entity';
import { planWorkSi } from '../model-routing/model-route-planner.rules';
import { SiteRegistry } from './bindings';
import { HostedModelGateway } from './gateway';
import { ReleaseStore } from './store';
import { WorkSiService } from './work-si.service';

jest.mock('../generators/data-generator/data-generator.service', () => ({
    DataGeneratorService: jest.fn(),
}));

const workId = 'c125d079-80d4-400a-a99d-9b99d41c2b72';
const origin = 'https://directory.example.com';
const endpoint = 'https://api.example.com/api/work-si/ask';
const viewerId = 'c2a8b320-191c-4428-912d-14341f82ad74';
const grantId = 'da469ec4-0843-4f36-bffb-c0acf146f023';
const otherId = 'df6515d1-1943-4c7c-926d-f4498de0c0b9';
const assignment = {
    workId,
    userId: 'owner',
    epoch: 1,
    discoverable: true,
    origin,
    endpoint,
    payer: 'workspace',
    evidenceTokenEnv: 'WORK_SI_EVIDENCE_PILOT',
    globalTokenEnv: 'WORK_SI_GLOBAL_PILOT',
    limit: 3,
    profiles: [
        {
            id: 'pilot',
            label: 'Pilot',
            gateway: 'http://127.0.0.1:7311',
            tokenEnv: 'WORK_SI_TOKEN_PILOT',
            workPolicy: {
                payer: 'workspace',
                schemas: ['directory-answer-v1', 'public-evidence-v1'],
            },
        },
    ],
};

// Minimal relations with the real member role checks and one-row release table.
const owner = new EntitySchema({
    name: 'User',
    columns: {
        id: { type: String, primary: true },
        username: { type: String, nullable: true },
        email: { type: String, nullable: true },
        committerName: { type: String, nullable: true },
        committerEmail: { type: String, nullable: true },
    },
});
const directory = new EntitySchema<Work>({
    name: 'Work',
    tableName: 'works',
    columns: {
        id: { type: 'uuid', primary: true },
        userId: { type: String },
        kind: { type: String },
        websiteTemplateId: { type: String },
        configCache: { type: 'simple-json' },
        pausedAt: { type: Date, nullable: true },
        tenantId: { type: 'uuid', nullable: true },
        organizationId: { type: 'uuid', nullable: true },
    },
    relations: { user: { type: 'many-to-one', target: 'User', joinColumn: { name: 'userId' } } },
});

const membership = new EntitySchema<WorkMember>({
    name: 'WorkMember',
    tableName: 'work_members',
    target: WorkMember,
    columns: {
        id: { type: 'uuid', primary: true },
        workId: { type: 'uuid' },
        userId: { type: String },
        role: { type: String },
        invitedById: { type: String, nullable: true },
        tenantId: { type: 'uuid', nullable: true },
        organizationId: { type: 'uuid', nullable: true },
    },
    uniques: [{ columns: ['workId', 'userId'] }],
    relations: {
        work: { type: 'many-to-one', target: 'Work', joinColumn: { name: 'workId' } },
        user: { type: 'many-to-one', target: 'User', joinColumn: { name: 'userId' } },
        invitedBy: { type: 'many-to-one', target: 'User', joinColumn: { name: 'invitedById' } },
    },
});

const original = process.env;
let db: DataSource;

afterEach(async () => {
    process.env = original;
    jest.restoreAllMocks();
    if (db?.isInitialized) await db.destroy();
});

async function fixture(noEvidence = false) {
    process.env = {
        ...original,
        WORK_SI_ENABLED: 'true',
        WORK_SI_TOKEN_PILOT: 't'.repeat(40),
        WORK_SI_EVIDENCE_PILOT: 'e'.repeat(40),
        WORK_SI_GLOBAL_PILOT: 'g'.repeat(40),
        WORK_SI_SIGNING_KEY: 's'.repeat(40),
        WORK_SI_PUBLIC_BINDINGS: JSON.stringify([assignment]),
    };
    db = await new DataSource({
        type: 'better-sqlite3',
        database: ':memory:',
        entities: [owner, directory, membership, WorkSiRelease],
        synchronize: true,
    }).initialize();
    const rows = db.getRepository<Work>('Work');
    const work = {
        id: workId,
        userId: assignment.userId,
        kind: 'directory',
        websiteTemplateId: 'classic',
        configCache: { aiChat: { enabled: true, connection: 'work-si', endpoint } },
    };
    await db.getRepository('User').insert({ id: work.userId });
    await db.getRepository('Work').insert(work);
    await db.getRepository('User').insert([{ id: viewerId }, { id: otherId }]);
    await db
        .getRepository('WorkMember')
        .insert({ id: grantId, workId, userId: viewerId, role: 'viewer' });
    const registry = new SiteRegistry();
    const store = new ReleaseStore(db);
    const binding = registry.resolve(work);
    const key = registry.signingKey;
    if (!binding || !key) throw new Error('Missing fixture publication settings');
    const release = {
        id: '6850f76c-bfcd-4ce2-b03f-6f7dfa1c8668',
        scope: binding.scope,
        deployment: 'fixture',
        profile: 'pilot',
        operation: 'approval',
        approvedBy: work.userId,
        activatedAt: new Date().toISOString(),
        sources: noEvidence ? [] : [{ slug: 'clock', title: 'Clock', description: 'Tracks time' }],
    };
    await store.publish(binding, key, 0, release);
    const works = new WorkRepository(rows);
    const members = new WorkMemberRepository(db.getRepository(WorkMember));
    const access = new WorkOwnershipService(works, members);
    const Generator = jest.fn<DataGeneratorService, []>();
    const service = new WorkSiService(works, access, new Generator(), store, { planWorkSi });
    const consult = jest
        .spyOn(HostedModelGateway.prototype, 'consult')
        .mockResolvedValue({ release: release.id, evidence: [] });
    const answer = jest
        .spyOn(HostedModelGateway.prototype, 'complete')
        .mockResolvedValue(JSON.stringify({ answer: 'It tracks time.', sources: ['clock'] }));
    const visit = () => service.visitor(origin, { question: 'How does Clock work?' });
    const user = await db.getRepository<User>('User').findOneByOrFail({ id: viewerId });
    return {
        access,
        answer,
        binding,
        consult,
        key,
        release,
        service,
        store,
        user,
        visit,
        work,
        works,
    };
}

it.each([
    { step: 'manifest', reads: 2, calls: 0 },
    { step: 'admission', reads: 2, calls: 0 },
    { step: 'reply', reads: 3, calls: 1 },
])('withholds $step on a withdrawal at the final Work lookup', async ({ step, reads, calls }) => {
    const { answer, binding, key, service, store, visit, works } = await fixture();
    const read = jest.spyOn(store, 'read');
    const load = works.findByIdForAccess.bind(works);
    let withdrawn = false;
    jest.spyOn(works, 'findByIdForAccess').mockImplementation(async (...args) => {
        if (!withdrawn && read.mock.calls.length === reads) {
            await store.publish(binding, key, 1);
            withdrawn = true;
        }
        return load(...args);
    });
    const request = step === 'manifest' ? service.manifest(origin) : visit();
    await expect(request).rejects.toMatchObject({ status: 404 });
    expect(withdrawn).toBe(true);
    expect(answer).toHaveBeenCalledTimes(calls);
});

it('keeps the active publication through a reservation and refuses a changed revision', async () => {
    const { answer, binding, key, release, service, store, visit, works } = await fixture();
    await expect(service.manifest(origin)).resolves.toMatchObject({ work_si_release: release.id });
    await expect(visit()).resolves.toMatchObject({ work_si_release: release.id });
    expect(answer).toHaveBeenCalledTimes(1);
    const read = store.read.bind(store);
    let reads = 0;
    jest.spyOn(store, 'read').mockImplementation(async (...args) => {
        const head = await read(...args);
        if (++reads === 2)
            await store.publish(binding, key, 1, {
                ...release,
                id: 'b6f3a5a9-4269-40d3-bc42-715b2cfd115f',
            });
        return head;
    });
    await expect(service.manifest(origin)).rejects.toMatchObject({ status: 404 });
    await expect(works.findByIdForAccess(workId)).resolves.toMatchObject({ id: workId });
    await expect(service.manifest(origin)).resolves.toMatchObject({
        work_si_release: 'b6f3a5a9-4269-40d3-bc42-715b2cfd115f',
    });
});

it('cannot match another Work at the same revision or an invalid revision', async () => {
    const { work, works } = await fixture();
    const id = 'a008015a-72bc-4555-9158-32702e56cff2';
    await db.getRepository('Work').insert({ ...work, id });
    await expect(works.findByIdForAccess(id)).resolves.toMatchObject({ id });
    await expect(works.findByIdForAccess(id, { workSiRevision: 1 })).resolves.toBeNull();
    for (const workSiRevision of [0, -1, 1.5, Number.NaN]) {
        await expect(works.findByIdForAccess(workId, { workSiRevision })).resolves.toBeNull();
    }
});

it.each([
    { change: 'transfer', update: { userId: 'other' } },
    { change: 'pause', update: { pausedAt: new Date(1) } },
    { change: 'template', update: { websiteTemplateId: 'unavailable' } },
    { change: 'chat disabled', update: { configCache: { aiChat: { enabled: false } } } },
])('observes $change on the last read even with the same signed release', async ({ update }) => {
    const { service, store, works } = await fixture();
    await db.getRepository('User').insert({ id: 'other' });
    const read = jest.spyOn(store, 'read');
    const load = works.findByIdForAccess.bind(works);
    jest.spyOn(works, 'findByIdForAccess').mockImplementation(async (...args) => {
        if (read.mock.calls.length === 2)
            await db.getRepository('Work').update({ id: workId }, update);
        return load(...args);
    });
    await expect(service.manifest(origin)).rejects.toMatchObject({ status: 404 });
    expect(read).toHaveBeenCalledTimes(2);
});

const question = { question: 'How does Clock work?' };

it.each([
    { step: 'metadata', reads: 1, calls: 0 },
    { step: 'replacement', reads: 2, calls: 0 },
    { step: 'ask', reads: 2, calls: 0 },
    { step: 'consult', reads: 2, calls: 0 },
    { step: 'work', reads: 3, calls: 0 },
    { step: 'global', reads: 4, calls: 1 },
    { step: 'reply', reads: 3, calls: 1 },
    { step: 'abstain', reads: 2, calls: 0 },
])(
    'withholds $step after a publication change inside the viewer check',
    async ({ step, reads, calls }) => {
        const { access, answer, binding, consult, key, release, service, store, user } =
            await fixture(step === 'abstain');
        const read = jest.spyOn(store, 'read');
        const view = access.ensureCanView.bind(access);
        let withdrawn = false;
        jest.spyOn(access, 'ensureCanView').mockImplementation(async (...args) => {
            const grant = await view(...args);
            if (!withdrawn && read.mock.calls.length === reads) {
                const next = step === 'replacement' ? { ...release, id: otherId } : undefined;
                await store.publish(binding, key, 1, next);
                withdrawn = true;
            }
            return grant;
        });
        const request = () => {
            if (step === 'metadata') return service.consultation(workId, user);
            if (step === 'consult') return service.consult(workId, user, question);
            if (step === 'work' || step === 'global') {
                return service.memberQuestion(workId, user, {
                    ...question,
                    target: step,
                    releaseId: release.id,
                });
            }
            return service.ask(workId, user, question);
        };
        await expect(request()).rejects.toMatchObject({ status: 404 });
        expect(withdrawn).toBe(true);
        expect(answer.mock.calls.length + consult.mock.calls.length).toBe(calls);
    },
);

it.each([
    { change: 'owner', update: null },
    { change: 'role', update: { role: 'editor' } },
    { change: 'reissue', update: { id: otherId } },
    { change: 'user', update: { userId: otherId } },
    { change: 'tenant', update: { tenantId: otherId } },
    { change: 'organization', update: { organizationId: otherId } },
])('checks $change in the final statement after permission succeeds', async ({ update }) => {
    const { access, answer, service, store, user } = await fixture();
    const read = jest.spyOn(store, 'read');
    const view = access.ensureCanView.bind(access);
    let changed = false;
    jest.spyOn(access, 'ensureCanView').mockImplementation(async (...args) => {
        const grant = await view(...args);
        if (!changed && read.mock.calls.length === 2) {
            if (update) await db.getRepository('WorkMember').update({ id: grantId }, update);
            else await db.getRepository('Work').update({ id: workId }, { userId: otherId });
            changed = true;
        }
        return grant;
    });
    await expect(service.ask(workId, user, question)).rejects.toMatchObject({ status: 404 });
    expect(changed).toBe(true);
    expect(answer).not.toHaveBeenCalled();
});

it('preserves creator and member delivery under unchanged grants', async () => {
    const { answer, consult, release, service, user, work } = await fixture();
    const creator = await db.getRepository<User>('User').findOneByOrFail({ id: work.userId });
    await expect(service.ask(workId, creator, question)).resolves.toMatchObject({
        work_si_release: release.id,
    });
    for (const target of ['work', 'global']) {
        await expect(
            service.memberQuestion(workId, user, { ...question, target, releaseId: release.id }),
        ).resolves.toMatchObject({ work_si_release: release.id });
    }
    expect(answer).toHaveBeenCalledTimes(2);
    expect(consult).toHaveBeenCalledTimes(1);
});

it('will not deliver a response to a different authenticated actor', async () => {
    const { answer, service, user, work } = await fixture();
    answer.mockImplementationOnce(() => {
        user.id = work.userId;
        return Promise.resolve(JSON.stringify({ answer: 'It tracks time.', sources: ['clock'] }));
    });
    await expect(service.ask(workId, user, question)).rejects.toMatchObject({ status: 404 });
    expect(answer).toHaveBeenCalledTimes(1);
});

it.each([{ role: 'editor' }, { id: otherId }])(
    'does not continue on a different grant %j even if access remains',
    async (change) => {
        const { answer, service, user } = await fixture();
        answer.mockImplementationOnce(async () => {
            await db.getRepository('WorkMember').update({ id: grantId }, change);
            return JSON.stringify({ answer: 'It tracks time.', sources: ['clock'] });
        });
        await expect(service.ask(workId, user, question)).rejects.toMatchObject({ status: 404 });
        expect(answer).toHaveBeenCalledTimes(1);
    },
);

it('checks the requesting actor again after the final statement', async () => {
    const { answer, service, store, user, work, works } = await fixture();
    const read = jest.spyOn(store, 'read');
    const load = works.findByIdForAccess.bind(works);
    jest.spyOn(works, 'findByIdForAccess').mockImplementation(async (...args) => {
        const current = await load(...args);
        if (args[1] && read.mock.calls.length === 2) user.id = work.userId;
        return current;
    });
    await expect(service.ask(workId, user, question)).rejects.toMatchObject({ status: 404 });
    expect(user.id).toBe(work.userId);
    expect(answer).not.toHaveBeenCalled();
});

it('preserves the access service denial when the viewer loses membership', async () => {
    const { answer, service, user } = await fixture();
    answer.mockImplementationOnce(async () => {
        await db.getRepository('WorkMember').update({ id: grantId }, { userId: otherId });
        return JSON.stringify({ answer: 'It tracks time.', sources: ['clock'] });
    });
    await expect(service.ask(workId, user, question)).rejects.toMatchObject({ status: 403 });
    expect(answer).toHaveBeenCalledTimes(1);
});
