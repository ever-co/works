import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { WORK_SI_MODEL } from '@ever-works/contracts';
import { DataSource } from 'typeorm';
import type { User } from '../entities/user.entity';
import { WorkSiFeedback } from '../entities/work-si-feedback.entity';
import { WorkSiRelease } from '../entities/work-si-release.entity';
import { planWorkSi } from '../model-routing/model-route-planner.rules';
import { invite } from './feedback';
import { HostedModelGateway } from './gateway';
import { ReleaseStore } from './store';
import { WorkSiService } from './work-si.service';

jest.mock('../database/repositories/work.repository', () => ({ WorkRepository: class {} }));
jest.mock('../services/work-ownership.service', () => ({ WorkOwnershipService: class {} }));
jest.mock('../generators/data-generator/data-generator.service', () => ({
    DataGeneratorService: class {},
}));

const original = process.env;
const actor = { id: 'manager' } as User;
const workId = 'directory';
const getItems = jest.fn(async () => [
    { slug: 'clock', name: 'Clock', description: 'Tracks time' },
]);
const assignment = {
    workId,
    userId: 'owner',
    tenantId: 'tenant',
    organizationId: 'org',
    epoch: 1,
    limit: 10,
    origin: 'https://directory.example.com',
    endpoint: 'https://api.example.com/api/work-si/ask',
    payer: 'workspace',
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

let db: DataSource;
let store: ReleaseStore;
let service: WorkSiService;
let permitted: boolean;
let viewer: boolean;
let paused: boolean;
let owner: string;

beforeEach(async () => {
    process.env = {
        ...original,
        WORK_SI_ENABLED: 'true',
        WORK_SI_FEEDBACK_ENABLED: 'true',
        WORK_SI_TOKEN_PILOT: 't'.repeat(40),
        WORK_SI_SIGNING_KEY: 's'.repeat(40),
        WORK_SI_PUBLIC_BINDINGS: JSON.stringify([assignment]),
    };
    db = await new DataSource({
        type: 'better-sqlite3',
        database: ':memory:',
        entities: [WorkSiRelease, WorkSiFeedback],
        synchronize: true,
    }).initialize();
    permitted = true;
    viewer = true;
    paused = false;
    getItems.mockClear();
    owner = assignment.userId;
    const work = () => ({
        id: workId,
        userId: owner,
        tenantId: assignment.tenantId,
        organizationId: assignment.organizationId,
        kind: 'directory',
        websiteTemplateId: 'classic',
        pausedAt: paused ? new Date() : null,
    });
    const model = { id: 'fixture', status: 'ready', model: WORK_SI_MODEL } as const;
    jest.spyOn(HostedModelGateway.prototype, 'provision').mockResolvedValue(model);
    jest.spyOn(HostedModelGateway.prototype, 'inspect').mockResolvedValue(model);
    store = new ReleaseStore(db);
    service = new WorkSiService(
        { findByIdForAccess: async () => work() } as never,
        {
            ensureCanManageMembers: async (id: string, user: string) => {
                if (!permitted || id !== workId || user !== 'manager')
                    throw new ForbiddenException();
                return { work: work() };
            },
            ensureCanView: (id: string, userId: string) =>
                Promise.resolve().then(() => {
                    if (!viewer || id !== workId) throw new ForbiddenException();
                    const member =
                        userId === owner ? null : { id: 'grant', workId, userId, role: 'viewer' };
                    return { work: work(), member };
                }),
            ensureIsOwner: async () => ({ work: work() }),
        } as never,
        { getItems } as never,
        store,
        { planWorkSi },
    );
});

afterEach(async () => {
    process.env = original;
    jest.restoreAllMocks();
    if (db.isInitialized) await db.destroy();
});

async function grant() {
    const { digest } = await service.preview(workId, actor);
    return { digest, revision: 0, slugs: ['clock'], profile: 'pilot' };
}

it.each([1, 2])('checks manager rights after knowledge read %i', async (cutoff) => {
    const input = await grant();
    let reads = 0;
    jest.spyOn(store, 'knowledge').mockImplementation(async () => {
        if (++reads === cutoff) permitted = false;
        return [];
    });
    await expect(service.activate(workId, actor, input)).rejects.toMatchObject({ status: 403 });
    expect(HostedModelGateway.prototype.provision).toHaveBeenCalledTimes(cutoff - 1);
    expect(await db.getRepository(WorkSiRelease).count()).toBe(0);
    permitted = true;
    expect(await service.activate(workId, actor, input)).toMatchObject({ status: 'ready' });
});

function onRead(change: () => void) {
    const read = store.read.bind(store);
    jest.spyOn(store, 'read').mockImplementationOnce(async (...args) => {
        const head = await read(...args);
        change();
        return head;
    });
}

it('does not fetch items from a transferred Work under a previous approval', async () => {
    const input = await grant();
    onRead(() => {
        owner = 'replacement';
    });
    await expect(service.activate(workId, actor, input)).rejects.toMatchObject({ status: 404 });
    expect(getItems).toHaveBeenCalledTimes(1); // Preview only.
    expect(HostedModelGateway.prototype.provision).not.toHaveBeenCalled();
});

it('withholds pending deployment status after management is lost', async () => {
    const input = await grant();
    jest.mocked(HostedModelGateway.prototype.provision).mockImplementationOnce(async () => {
        permitted = false;
        return { id: 'fixture', status: 'pending', model: WORK_SI_MODEL } as const;
    });
    await expect(service.activate(workId, actor, input)).rejects.toMatchObject({ status: 403 });
    expect(await db.getRepository(WorkSiRelease).count()).toBe(0);
    expect(HostedModelGateway.prototype.inspect).not.toHaveBeenCalled();
});

it.each(['status', 'replay', 'revoke'] as const)(
    'rejects %s if management is lost during the release read',
    async (action) => {
        const input = await grant();
        await service.activate(workId, actor, input);
        onRead(() => {
            permitted = false;
        });
        const request = {
            status: () => service.status(workId, actor),
            replay: () => service.activate(workId, actor, input),
            revoke: () => service.revoke(workId, actor, { revision: 1 }),
        };
        await expect(request[action]()).rejects.toMatchObject({ status: 403 });
        expect(await db.getRepository(WorkSiRelease).findOneByOrFail({ workId })).toMatchObject({
            revision: 1,
        });
        expect(HostedModelGateway.prototype.provision).toHaveBeenCalledTimes(1);
    },
);

it('permits a current manager to withdraw a paused release', async () => {
    await service.activate(workId, actor, await grant());
    paused = true;
    await expect(service.revoke(workId, actor, { revision: 1 })).resolves.toEqual({
        status: 'revoked',
    });
});

async function feedback() {
    await service.activate(workId, actor, await grant());
    const row = await db.getRepository(WorkSiRelease).findOneByOrFail({ workId });
    const { release } = JSON.parse(row.manifest);
    const scope = {
        key: process.env.WORK_SI_SIGNING_KEY!,
        binding: release.scope,
        release: release.id,
    };
    const ticket = invite(scope, 'reader', 'work', ['clock']);
    return { scope, input: { ticket, reason: 'citation' } };
}

it('does not submit a signed report when viewing rights lapse during the release read', async () => {
    const { scope, input } = await feedback();
    const reader = { id: 'reader' } as User;
    onRead(() => {
        viewer = false;
    });
    await expect(service.submitFeedback(workId, reader, input)).rejects.toMatchObject({
        status: 403,
    });
    expect(await store.feedback.pending(scope)).toEqual([]);
    viewer = true;
    await expect(service.submitFeedback(workId, reader, input)).resolves.toEqual({
        submitted: true,
    });
    expect(await store.feedback.pending(scope)).toHaveLength(1);
});

it('does not resolve feedback for a former owner who can still view the Work', async () => {
    const { scope, input: reportInput } = await feedback();
    await store.feedback.submit(scope, 'reader', reportInput);
    const [report] = await store.feedback.pending(scope);
    const previous = { id: owner } as User;
    onRead(() => {
        owner = 'replacement';
    });
    const input = { id: report.id, decision: 'reviewed' };
    await expect(service.resolveFeedback(workId, previous, input)).rejects.toMatchObject({
        status: 404,
    });
    expect(await store.feedback.pending(scope)).toEqual([report]);
    owner = assignment.userId;
    await expect(service.resolveFeedback(workId, previous, input)).resolves.toEqual({
        decision: 'reviewed',
    });
    expect(await store.feedback.pending(scope)).toEqual([]);
});
