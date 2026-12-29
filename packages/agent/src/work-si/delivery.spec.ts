import 'reflect-metadata';
import { DataSource, EntitySchema } from 'typeorm';
import { WorkRepository } from '../database/repositories/work.repository';
import type { Work } from '../entities/work.entity';
import { WorkSiRelease } from '../entities/work-si-release.entity';
import { planWorkSi } from '../model-routing/model-route-planner.rules';
import { SiteRegistry } from './bindings';
import { HostedModelGateway } from './gateway';
import { ReleaseStore } from './store';
import { WorkSiService } from './work-si.service';

jest.mock('../services/work-ownership.service', () => ({ WorkOwnershipService: jest.fn() }));
jest.mock('../generators/data-generator/data-generator.service', () => ({
    DataGeneratorService: jest.fn(),
}));

const workId = 'c125d079-80d4-400a-a99d-9b99d41c2b72';
const origin = 'https://directory.example.com';
const endpoint = 'https://api.example.com/api/work-si/ask';
const assignment = {
    workId,
    userId: 'owner',
    epoch: 1,
    discoverable: true,
    origin,
    endpoint,
    payer: 'workspace',
    limit: 3,
    profiles: [
        {
            id: 'pilot',
            label: 'Pilot',
            gateway: 'http://127.0.0.1:7311',
            tokenEnv: 'WORK_SI_TOKEN_PILOT',
            workPolicy: { payer: 'workspace', schemas: ['directory-answer-v1'] },
        },
    ],
};

// Only the Work access query's columns and relation, plus the real one-row release table.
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
    },
    relations: { user: { type: 'many-to-one', target: 'User', joinColumn: { name: 'userId' } } },
});

const original = process.env;
let db: DataSource;

afterEach(async () => {
    process.env = original;
    jest.restoreAllMocks();
    if (db?.isInitialized) await db.destroy();
});

async function fixture() {
    process.env = {
        ...original,
        WORK_SI_ENABLED: 'true',
        WORK_SI_TOKEN_PILOT: 't'.repeat(40),
        WORK_SI_SIGNING_KEY: 's'.repeat(40),
        WORK_SI_PUBLIC_BINDINGS: JSON.stringify([assignment]),
    };
    db = await new DataSource({
        type: 'better-sqlite3',
        database: ':memory:',
        entities: [owner, directory, WorkSiRelease],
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
        sources: [{ slug: 'clock', title: 'Clock', description: 'Tracks time' }],
    };
    await store.publish(binding, key, 0, release);
    const works = new WorkRepository(rows);
    const service = new WorkSiService(works, {} as never, {} as never, store, { planWorkSi });
    const answer = jest
        .spyOn(HostedModelGateway.prototype, 'complete')
        .mockResolvedValue(JSON.stringify({ answer: 'It tracks time.', sources: ['clock'] }));
    const visit = () => service.visitor(origin, { question: 'How does Clock work?' });
    return { answer, binding, key, release, service, store, visit, work, works };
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
