import 'reflect-metadata';
import { DataSource, EntitySchema } from 'typeorm';
import { DomainEvent } from '../entities/domain-event.entity';
import { DomainEventKnowledgeFloor } from '../entities/domain-event-knowledge-floor.entity';
import { DomainEventRelayState } from '../entities/domain-event-relay-state.entity';
import { DomainEventRetentionService } from '../domain-events/domain-event-retention.service';
import { knowledgeKey } from '../domain-events/knowledge-retention';
import { WorkSiRelease } from '../entities/work-si-release.entity';
import { WORK_SI_MODEL } from '@ever-works/contracts';
import { WorkSiTraining } from '../entities/work-si-training.entity';
import type { User } from '../entities/user.entity';
import type { Work } from '../entities/work.entity';
import { WorkMemberRole } from '../entities/types';
import type { WorkRepository } from '../database/repositories/work.repository';
import type { WorkOwnershipService, WorkAccessResult } from '../services/work-ownership.service';
import type { DataGeneratorService } from '../generators/data-generator/data-generator.service';
import { planWorkSi } from '../model-routing/model-route-planner.rules';
import { signature } from './evidence';
import { HostedModelGateway } from './gateway';
import { WorkSiService } from './work-si.service';
import { SiteRegistry, digest, type Binding } from './bindings';
import { ReleaseStore } from './store';
import {
    publicSummaries,
    validKnowledge,
    withSummaries,
    type KnowledgeGrant,
    type KnowledgeRow,
} from './knowledge';

jest.mock('../database/repositories/work.repository', () => ({ WorkRepository: jest.fn() }));
jest.mock('../services/work-ownership.service', () => ({ WorkOwnershipService: jest.fn() }));
jest.mock('../generators/data-generator/data-generator.service', () => ({
    DataGeneratorService: jest.fn(),
}));

const grant = {
    documentId: 'c125d079-80d4-400a-a99d-9b99d41c2b72',
    itemSlug: 'clock',
    revision: 2,
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    audience: 'public' as const,
};
const binding: Binding = {
    workId: 'demo',
    tenantId: 'tenant',
    scope: 'release',
    ownerId: 'owner',
    origin: 'https://demo.example.com',
    endpoint: '/api/work-si/ask',
    limit: 5,
    profiles: [],
    knowledge: [grant],
};
const row: KnowledgeRow = {
    id: grant.documentId,
    workId: 'demo',
    tenantId: 'tenant',
    organizationId: null,
    kbDocumentClass: 'glossary' as KnowledgeRow['kbDocumentClass'],
    version: 1,
    locked: false,
    language: 'en',
    revision: 2,
    status: 'active' as KnowledgeRow['status'],
    description: 'Exports CSV reports.',
    archivedAt: null,
};
const parent = new EntitySchema({
    name: 'Work',
    columns: {
        id: { type: String, primary: true },
        userId: { type: String },
        tenantId: { type: String, nullable: true },
        organizationId: { type: String, nullable: true },
    },
});
const model = {
    name: 'WorkKnowledgeDocument',
    columns: {
        id: { type: String, primary: true },
        workId: { type: String },
        tenantId: { type: String, nullable: true },
        organizationId: { type: String, nullable: true },
        revision: { type: Number },
        version: { type: Number, default: 1 },
        kbDocumentClass: { type: String },
        reviewState: { type: String, nullable: true },
        language: { type: String },
        locked: { type: Boolean },
        lockMode: { type: String, nullable: true },
        decision: { type: 'simple-json' as const, nullable: true },
        consolidation: { type: 'simple-json' as const, nullable: true },
        status: { type: String },
        description: { type: String },
        archivedAt: { type: Date, nullable: true },
    },
};

it('only admits explicitly reviewed, current summaries from this Work', () => {
    expect(validKnowledge([grant])).toBe(true);
    expect(validKnowledge([grant, grant])).toBe(false);
    expect(
        validKnowledge([
            grant,
            { ...grant, itemSlug: 'alias', documentId: grant.documentId.toUpperCase() },
        ]),
    ).toBe(false);
    expect(validKnowledge([{ ...grant, audience: 'company' }])).toBe(false);
    for (const delta of [
        { workId: 'sibling' },
        { tenantId: 'other' },
        { organizationId: 'org' },
        { archivedAt: new Date() },
        { revision: 3 },
        { description: 'internal@example.com' },
    ]) {
        expect(publicSummaries(binding, [{ ...row, ...delta }])).toEqual([]);
    }
    expect(publicSummaries(binding, [row], grant.expiresAt * 1000)).toEqual([]);
});

it('resolves a legacy personal document only for its current Work owner', async () => {
    const db = await new DataSource({
        type: 'better-sqlite3',
        database: ':memory:',
        synchronize: true,
        entities: [parent, new EntitySchema<KnowledgeRow>(model)],
    }).initialize();
    try {
        const store = new ReleaseStore(db);
        const personal = {
            ...binding,
            tenantId: null,
            organizationId: null,
            knowledge: [{ ...grant, documentId: grant.documentId.toUpperCase() }],
        };
        const works = db.getRepository('Work');
        const docs = db.getRepository<KnowledgeRow>('WorkKnowledgeDocument');
        await works.insert({ id: binding.workId, userId: 'owner' });
        await docs.insert(row);
        // A missing tenant on the parent cannot absorb a tenant's document.
        expect(await store.knowledge(personal)).toEqual([]);
        await docs.update({ id: row.id }, { tenantId: null });
        expect(await store.knowledge(personal)).toHaveLength(1);
        for (const delta of [
            { ownerId: undefined },
            { ownerId: 'other' },
            { organizationId: 'company' },
            { tenantId: 'tenant' },
        ]) {
            expect(await store.knowledge({ ...personal, ...delta })).toEqual([]);
        }
        await works.update({ id: binding.workId }, { userId: 'other' });
        expect(await store.knowledge(personal)).toEqual([]);
    } finally {
        await db.destroy();
    }
});

it('rejects proposed, superseded and malformed review states', () => {
    const accepted = { status: 'accepted' };
    const promoted = { state: 'promoted', reason: 'Reviewed', runAt: new Date().toISOString() };
    for (const delta of [
        { version: 0 },
        { version: 1.5 },
        { version: undefined },
        { reviewState: 'proposed' },
        { kbDocumentClass: 'decision' },
        { decision: { status: 'proposed' } },
        { decision: { status: 'archived' } },
        { decision: { status: 'superseded' } },
        { decision: { ...accepted, supersededByDocId: 'other' } },
        { consolidation: { ...promoted, state: 'superseded' } },
        { consolidation: { ...promoted, supersededById: 'other' } },
    ]) {
        expect(publicSummaries(binding, [{ ...row, ...delta } as KnowledgeRow])).toEqual([]);
    }
    const reviewed = {
        ...row,
        reviewState: 'accepted',
        kbDocumentClass: 'decision',
        decision: accepted,
        consolidation: promoted,
    } as KnowledgeRow;
    expect(publicSummaries(binding, [reviewed])).toHaveLength(1);
});

it.each([
    { revision: 3 },
    { version: 2 },
    { locked: true },
    { reviewState: 'proposed' as KnowledgeRow['reviewState'] },
])(
    'withdraws the signed projection on a KB change %j without exporting document metadata',
    async (change) => {
        const db = await new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            synchronize: true,
            entities: [WorkSiRelease, parent, new EntitySchema<KnowledgeRow>(model)],
        }).initialize();
        try {
            const docs = db.getRepository<KnowledgeRow>('WorkKnowledgeDocument');
            await db
                .getRepository('Work')
                .insert({ id: 'demo', userId: 'owner', tenantId: 'tenant' });
            await docs.insert(row);
            const store = new ReleaseStore(db);
            const summaries = await store.knowledge(binding);
            expect(summaries).toMatchObject([
                { slug: 'clock', text: row.description, version: 1, receipt: { revision: 2 } },
            ]);
            const sources = withSummaries(
                [{ slug: 'clock', title: 'Clock', description: 'Time tracker' }],
                summaries,
            );
            expect(sources[0].description).toBe('Time tracker · Exports CSV reports.');
            expect(sources[0]).not.toHaveProperty('version');
            expect(sources[0]).not.toHaveProperty('receipt');
            expect(JSON.stringify(sources)).not.toContain(grant.documentId);
            const key = 's'.repeat(40);
            await store.publish(binding, key, 0, {
                id: 'proof',
                scope: binding.scope,
                operation: 'op',
                approvedBy: 'owner',
                profile: 'q',
                deployment: 'd',
                activatedAt: new Date().toISOString(),
                sources,
                knowledgeDigest: digest(summaries),
            });
            expect((await store.read(binding, key)).release?.id).toBe('proof');
            await docs.update({ id: grant.documentId }, change);
            expect((await store.read(binding, key)).release).toBeUndefined();
        } finally {
            await db.destroy();
        }
    },
);

it('retains the historical summary proof only for well-formed KB input', () => {
    const prefix = 'x'.repeat(599);
    const description = prefix + '🌐';
    const summaries = publicSummaries(binding, [{ ...row, description }]);
    expect(summaries).toEqual([{ slug: 'clock', text: description.slice(0, 600), version: 1 }]);
    const source = { slug: 'clock', title: 'Clock', description: 'Base' };
    expect(withSummaries([source], summaries)).toEqual([
        { ...source, description: 'Base · ' + prefix },
    ]);
    for (const unit of ['\ud800', '\udfff']) {
        expect(publicSummaries(binding, [{ ...row, description: prefix + unit }])).toEqual([]);
    }
});

it('withholds malformed corrections without reviving the original listing', () => {
    const knowledge = [{ ...grant, correctedAt: 200, expiresAt: 400 }];
    const source = { slug: 'clock', title: 'Clock', description: 'Superseded' };
    const project = (description: string) => {
        const summaries = publicSummaries(
            { ...binding, knowledge },
            [{ ...row, description }],
            300000,
        );
        return withSummaries([source], summaries, knowledge);
    };
    const exact = 'x'.repeat(598) + '🌐';
    expect(project(exact)).toEqual([{ ...source, description: exact }]);
    expect(project('x'.repeat(599) + '🌐')).toEqual([]);
    for (const unit of ['\ud800', '\udfff']) {
        expect(project('x'.repeat(599) + unit)).toEqual([]);
        expect(project('before' + unit + 'after')).toEqual([]);
    }
});

it('uses only an active approved correction and never revives the superseded text', () => {
    const corrected = { ...grant, correctedAt: 200, expiresAt: 400 };
    const mode = { ...binding, knowledge: [corrected] };
    const sources = [{ slug: 'clock', title: 'Clock', description: 'No exports.' }];
    const project = (time: number, rows = [row]) =>
        withSummaries(sources, publicSummaries(mode, rows, time * 1000), mode.knowledge);
    expect(validKnowledge([corrected])).toBe(true);
    for (const correctedAt of [-1, 0, 1.5, 400, 900]) {
        expect(validKnowledge([{ ...corrected, correctedAt }])).toBe(false);
    }
    expect(project(199)).toEqual([]);
    expect(project(200)).toEqual([{ ...sources[0], description: row.description }]);
    expect(project(400)).toEqual([]);
    expect(project(300, [])).toEqual([]);
    expect(project(300, [{ ...row, revision: 3 }])).toEqual([]);
    for (const description of ['https://private.example', 'ABC\u0000DEF', 'x'.repeat(601)]) {
        expect(project(300, [{ ...row, description }])).toEqual([]);
    }
});

it.each(
    [
        { type: 'kb.document.deleted', aggregateVersion: 4 },
        { type: 'kb.document.archived', aggregateVersion: 4 },
        { type: 'kb.document.updated', aggregateVersion: 4, visibility: 'private' },
        { type: 'kb.document.review_changed', aggregateVersion: 5 },
        // The outbox stores aggregate IDs as text. A withdrawal can arrive
        // under a different spelling of the same UUID before retention.
        {
            type: 'kb.document.archived',
            aggregateId: grant.documentId.toUpperCase(),
            aggregateVersion: 4,
        },
        {
            type: 'kb.document.updated',
            aggregateId: grant.documentId.replace('a99d', 'A99D'),
            aggregateVersion: 4,
            visibility: 'private',
        },
    ].flatMap((withdrawal) => [false, true].map((retained) => ({ withdrawal, retained }))),
)(
    'replays scoped outbox metadata and permanently withdraws on %j',
    async ({ withdrawal, retained }) => {
        const db = await new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            synchronize: true,
            entities: [
                WorkSiRelease,
                DomainEvent,
                DomainEventKnowledgeFloor,
                DomainEventRelayState,
                parent,
                new EntitySchema<KnowledgeRow>(model),
            ],
        }).initialize();
        try {
            const scope = { ...binding, organizationId: 'company' };
            const docs = db.getRepository<KnowledgeRow>('WorkKnowledgeDocument');
            const events = db.getRepository(DomainEvent);
            const retention = new DomainEventRetentionService(db);
            const purge = () => retention.purge(new Date('2026-10-01T12:00:00Z'), 30);
            await db.getRepository(DomainEventRelayState).insert({ id: 'relay' });
            const store = new ReleaseStore(db);
            const key = 'k'.repeat(40);
            let seq = 0;
            const emit = (change: Partial<Omit<DomainEvent, 'data' | 'previous'>>) =>
                events.insert({
                    id: 'evt_' + ++seq,
                    seq: retained ? seq : null,
                    dispatchedAt: retained ? new Date('2026-01-01T12:00:00Z') : null,
                    tenantId: binding.tenantId,
                    organizationId: scope.organizationId,
                    aggregateType: 'kb_document',
                    aggregateId: grant.documentId,
                    aggregateVersion: 4,
                    type: 'kb.document.updated',
                    version: 1,
                    actorType: 'system',
                    actorId: 'system',
                    changedFields: [],
                    data: { body: 'Private event snapshot' },
                    previous: {},
                    occurredAt: new Date(),
                    ...change,
                });
            await db.getRepository('Work').insert({
                id: 'demo',
                userId: 'owner',
                tenantId: 'tenant',
                organizationId: 'company',
            });
            await docs.insert({ ...row, version: 4, tenantId: null });
            for (const delta of [
                { ownerId: 'other' },
                { organizationId: null },
                { tenantId: null },
                { tenantId: 'other' },
            ]) {
                expect(await store.knowledge({ ...scope, ...delta })).toEqual([]);
            }
            await emit({});
            const accepted = await store.knowledge(scope);
            expect(accepted).toHaveLength(1);
            expect(JSON.stringify(accepted)).not.toContain('Private event snapshot');
            // Same-version replay and events from other scopes or older generations
            // cannot replace the authoritative row or contribute a second source.
            await emit({});
            await emit({ type: 'kb.document.archived', aggregateVersion: 3 });
            await emit({ ...withdrawal, organizationId: 'other' });
            await emit({ ...withdrawal, tenantId: 'other' });
            await emit({ ...withdrawal, aggregateType: 'kb_folder' });
            await emit({ ...withdrawal, aggregateId: 'sibling' });
            expect(await store.knowledge(scope)).toEqual(accepted);
            const sources = withSummaries(
                [{ slug: 'clock', title: 'Clock', description: 'Tracker' }],
                accepted,
            );
            await store.publish(scope, key, 0, {
                id: 'release',
                scope: scope.scope,
                operation: 'op',
                approvedBy: 'owner',
                profile: 'q',
                deployment: 'd',
                activatedAt: new Date().toISOString(),
                sources,
                knowledgeDigest: digest(accepted),
            });
            if (retained) {
                // Other organizations, tenants, aggregate kinds and older revisions
                // must have no effect when the entire visible feed is pruned.
                await purge();
                expect(await events.count()).toBe(0);
                expect(await new ReleaseStore(db).knowledge(scope)).toEqual(accepted);
                expect((await store.read(scope, key)).release?.id).toBe('release');
            }
            await emit(withdrawal);
            await emit({ aggregateVersion: 3 });
            if (retained) {
                // No reader sees this denial until after the payload is gone.
                await purge();
                await emit({ aggregateVersion: 2 });
                await purge();
                expect(await events.count()).toBe(0);
                const floors = await db.getRepository(DomainEventKnowledgeFloor).find();
                const wanted = knowledgeKey(
                    binding.tenantId,
                    scope.organizationId,
                    grant.documentId,
                );
                expect(Number(floors.find((f) => f.scopeHash === wanted)?.minimumVersion)).toBe(5);
                expect(JSON.stringify(floors)).not.toContain('Private event snapshot');
                expect(JSON.stringify(floors)).not.toContain(grant.documentId);
            }
            const restarted = new ReleaseStore(db);
            expect(await restarted.knowledge(scope)).toEqual([]);
            expect(await restarted.read(scope, key)).toMatchObject({ revision: 2 });
            // Simulate a subsequent accepted revision by moving the
            // live version forward. Even healthy fresh evidence needs reapproval.
            await docs.update({ id: grant.documentId }, { version: 6 });
            expect(await restarted.knowledge(scope)).toHaveLength(1);
            expect((await restarted.read(scope, key)).release).toBeUndefined();
            const head = await db
                .getRepository(WorkSiRelease)
                .findOneByOrFail({ workId: binding.workId });
            expect(JSON.parse(head.manifest).release).toBeNull();
            expect(head.manifest).not.toContain('Tracker');
            await expect(restarted.publish(scope, key, 1)).rejects.toMatchObject({ status: 409 });
        } finally {
            await db.destroy();
        }
    },
);

describe('Signed publication dates', () => {
    const originalEnv = process.env;
    const originalNow = Date.now;
    const checkedAt = Date.parse('2026-12-20T12:00:00Z');
    const seconds = checkedAt / 1000;
    const endpoint = 'https://api.example.com/api/work-si/ask';
    const work: Pick<
        Work,
        | 'id'
        | 'userId'
        | 'tenantId'
        | 'organizationId'
        | 'kind'
        | 'websiteTemplateId'
        | 'configCache'
    > = {
        id: 'demo',
        userId: 'owner',
        tenantId: 'tenant',
        organizationId: null,
        kind: 'directory',
        websiteTemplateId: 'classic',
        configCache: { aiChat: { enabled: true, connection: 'work-si', endpoint } },
    };
    const owner = { id: work.userId } as User;
    const items = [
        {
            slug: 'clock',
            name: 'Clock',
            description: 'No exports.',
            category: 'tools',
            tags: [],
            source_url: 'https://demo.example.com/item/clock',
        },
    ];
    const profile = {
        id: 'pilot',
        label: 'Self-hosted',
        gateway: 'http://127.0.0.1:7311',
        tokenEnv: 'WORK_SI_TOKEN_PILOT',
        workPolicy: { payer: 'workspace', schemas: ['directory-answer-v1'] },
    };
    const sourceRef = digest({ slug: 'clock', title: 'Clock', description: 'No exports.' });
    let db: DataSource;
    let store: ReleaseStore;

    beforeEach(async () => {
        jest.spyOn(Date, 'now').mockReturnValue(checkedAt);
        db = await new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            synchronize: true,
            entities: [
                WorkSiRelease,
                WorkSiTraining,
                parent,
                new EntitySchema<KnowledgeRow>(model),
            ],
        }).initialize();
        await db
            .getRepository('Work')
            .insert({ id: work.id, userId: work.userId, tenantId: work.tenantId });
        await db.getRepository<KnowledgeRow>('WorkKnowledgeDocument').insert(row);
        store = new ReleaseStore(db);
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        if (db?.isInitialized) await db.destroy();
        expect(Object.is(process.env, originalEnv)).toBe(true);
        expect(Date.now).toBe(originalNow);
    });

    async function fixture(knowledge: KnowledgeGrant[], licenseExpiry = seconds + 60) {
        const assignment = {
            workId: work.id,
            userId: work.userId,
            tenantId: work.tenantId,
            origin: binding.origin,
            endpoint,
            profiles: [profile],
            limit: 3,
            payer: 'workspace',
            epoch: 1,
            knowledge,
            training: {
                tokenEnv: 'WORK_SI_TRAINING_TOKEN_PILOT',
                policyEpoch: 1,
                expiresAt: licenseExpiry,
                licenses: [{ sourceRef, rightsRef: 'license1' }],
            },
        };
        const key = 's'.repeat(40);
        const settings = {
            WORK_SI_ENABLED: 'true',
            WORK_SI_SIGNING_KEY: key,
            WORK_SI_TRAINING_ENABLED: 'true',
            WORK_SI_PUBLIC_BINDINGS: JSON.stringify([assignment]),
            WORK_SI_TOKEN_PILOT: 'p'.repeat(40),
            WORK_SI_TRAINING_TOKEN_PILOT: 't'.repeat(40),
        };
        jest.replaceProperty(process, 'env', { NODE_ENV: 'test', ...settings });
        jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected request'));
        const site = new SiteRegistry(settings).resolve(work);
        if (!site) throw new Error('Invalid test binding');
        const ready = { id: 'model', status: 'ready' as const, model: WORK_SI_MODEL };
        const provision = jest
            .spyOn(HostedModelGateway.prototype, 'provision')
            .mockResolvedValue(ready);
        jest.spyOn(HostedModelGateway.prototype, 'inspect').mockResolvedValue(ready);
        const complete = jest
            .spyOn(HostedModelGateway.prototype, 'complete')
            .mockRejectedValue(new Error('Unexpected completion'));
        const directory = work as Work;
        const authorized: WorkAccessResult = {
            work: directory,
            member: null,
            role: WorkMemberRole.OWNER,
            isCreator: true,
        };
        const works: Pick<WorkRepository, 'findByIdForAccess'> = {
            findByIdForAccess: () => Promise.resolve(directory),
        };
        const access: Pick<WorkOwnershipService, 'ensureCanManageMembers' | 'ensureIsOwner'> = {
            ensureCanManageMembers: () => Promise.resolve(authorized),
            ensureIsOwner: () => Promise.resolve(authorized),
        };
        const data: Pick<DataGeneratorService, 'getItems'> = {
            getItems: () => Promise.resolve(items),
        };
        const service = new WorkSiService(
            works as WorkRepository,
            access as WorkOwnershipService,
            data as DataGeneratorService,
            store,
            { planWorkSi },
        );
        const preview = await service.preview(work.id, owner);
        const request = {
            profile: profile.id,
            revision: 0,
            digest: preview.digest,
            slugs: ['clock'],
        };
        const activate = () => service.activate(work.id, owner, request);
        return { key, service, site, preview, activate, provision, complete };
    }

    it('preserves a historical signed release, exact retry and withdrawal', async () => {
        const { service, site, key, activate, provision, preview } = await fixture([
            { ...grant, expiresAt: checkedAt - 1000 },
        ]);
        const operation = digest([
            site.scope,
            work.userId,
            0,
            preview.digest,
            profile.id,
            ['clock'],
        ]);
        await store.publish(site, key, 0, {
            id: 'historical',
            scope: site.scope,
            operation,
            sources: preview.sources,
            knowledgeDigest: digest(await store.knowledge(site)),
            approvedBy: work.userId,
            profile: profile.id,
            deployment: 'model',
            activatedAt: '2026-12-19T13:00:00.000Z',
        });
        expect((await store.read(site, key)).release?.id).toBe('historical');
        await expect(activate()).resolves.toEqual({ status: 'ready', id: 'historical' });
        expect(provision).not.toHaveBeenCalled();
        await expect(service.revoke(work.id, owner, { revision: 1 })).resolves.toEqual({
            status: 'revoked',
        });
        expect(await store.read(site, key)).toMatchObject({ revision: 2, release: undefined });
    });

    it('honors earlier second-based license deadlines', async () => {
        const { activate, service } = await fixture([]);
        await activate();
        const view = await service.trainingView(work.id, owner);
        const decision = {
            action: 'approve',
            revision: 0,
            digest: view.digest,
            sourceRefs: [sourceRef],
            confirmRights: true,
        };
        const approved = await service.trainingDecision(work.id, owner, decision);
        expect(approved.approval?.expiresAt).toBe(seconds + 60);
    });

    it('can withdraw a prior signed approval with a historical expiry', async () => {
        const { activate, service, key } = await fixture([], checkedAt - 1000);
        await activate();
        const view = await service.trainingView(work.id, owner);
        const approval = {
            consentRef: 'earlier',
            sourceRefs: [sourceRef],
            expiresAt: seconds + 60,
        };
        // A historical receipt predates the ownership generation required for new decisions.
        const decision = {
            actor: work.userId,
            digest: view.digest,
            recordedAt: seconds - 100,
            approval,
        };
        const revision = 1;
        const mac = signature(key, ['work-si-training-v1', work.id, revision, decision]);
        await db.getRepository(WorkSiTraining).insert({
            workId: work.id,
            revision,
            receipt: JSON.stringify({ decision, mac }),
        });
        expect((await service.trainingView(work.id, owner)).approval).toEqual(approval);
        const withdrawn = await service.trainingDecision(work.id, owner, {
            action: 'withdraw',
            revision: 1,
        });
        expect(withdrawn.revision).toBe(2);
        expect(withdrawn.approval).toBeUndefined();
    });

    it('rechecks the signed correction at answer time without changing the public source shape', async () => {
        const effectiveAt = seconds - 300;
        const expiresAt = seconds + 10;
        const { activate, service, site, key, complete } = await fixture([
            { ...grant, correctedAt: effectiveAt, expiresAt },
        ]);
        await activate();
        const head = await store.read(site, key);

        const observations: { checked: number; digest?: string }[] = [];
        const read = store.read.bind(store);
        jest.spyOn(store, 'read').mockImplementation(async (scope, signingKey) => {
            const result = await read(scope, signingKey);
            if (result.release)
                observations.push({
                    checked: Date.now() / 1000,
                    digest: result.release.knowledgeDigest,
                });
            return result;
        });
        const proof = await store.knowledge(site);
        expect(proof).toMatchObject([
            { correctedAt: effectiveAt, receipt: { revision: grant.revision } },
        ]);
        expect(digest(proof)).toBe(head.release?.knowledgeDigest);
        const completion = JSON.stringify({ answer: row.description, sources: ['clock'] });
        complete.mockImplementationOnce(() => {
            jest.mocked(Date.now).mockReturnValue(checkedAt + 5000);
            return Promise.resolve(completion);
        });
        const ask = () =>
            service.visitor(binding.origin, { question: 'Does Clock export reports?' });
        const reply = await ask();
        expect(observations[0]).toEqual({ checked: seconds, digest: digest(proof) });
        expect(observations.at(-1)).toEqual({ checked: seconds + 5, digest: digest(proof) });
        expect(reply.work_si_release).toBe(head.release?.id);
        expect(reply.claims).toEqual([
            {
                source: 'clock',
                path: '/item/clock',
                digest: digest({ slug: 'clock', title: 'Clock', description: row.description }),
                span: { field: 'description', start: 0, end: row.description?.length },
            },
        ]);
        expect(JSON.stringify(reply)).not.toContain(grant.documentId);
        complete.mockImplementationOnce(() => {
            jest.mocked(Date.now).mockReturnValue(expiresAt * 1000);
            return Promise.resolve(completion);
        });
        await expect(ask()).rejects.toMatchObject({ status: 404 });
        expect((await store.read(site, key)).release).toBeUndefined();
        jest.mocked(Date.now).mockReturnValue(checkedAt);
        await expect(ask()).rejects.toMatchObject({ status: 404 });
        expect(complete).toHaveBeenCalledTimes(2);
    });

    it.each([checkedAt - 1000, 253_402_300_800])(
        'refuses a millisecond deadline or expanded year (%i) before provisioning or signing',
        async (expiresAt) => {
            const { activate, provision, site, key } = await fixture([{ ...grant, expiresAt }]);
            expect(await store.knowledge(site)).toHaveLength(1);
            await expect(activate()).rejects.toMatchObject({
                status: 400,
                message: expect.stringContaining('Unix seconds'),
            });
            expect(provision).not.toHaveBeenCalled();
            expect(await store.read(site, key)).toEqual({ revision: 0, calls: 0 });
        },
    );

    it('rejects a past millisecond license deadline before minting a shorter approval', async () => {
        const { activate, service, key } = await fixture([], checkedAt - 1000);
        await activate();
        const view = await service.trainingView(work.id, owner);
        expect(view.examples.map((x) => x.sourceRef)).toEqual([sourceRef]);
        const decision = {
            action: 'approve',
            revision: 0,
            digest: view.digest,
            sourceRefs: [sourceRef],
            confirmRights: true,
        };
        await expect(service.trainingDecision(work.id, owner, decision)).rejects.toMatchObject({
            status: 400,
            message: expect.stringContaining('Unix seconds'),
        });
        expect((await store.training.latest(work.id, key)).revision).toBe(0);
    });

    it('accepts a Unix deadline through the final second of year 9999', async () => {
        const { activate, site, key } = await fixture([
            { ...grant, expiresAt: Date.parse('9999-12-31T23:59:59Z') / 1000 },
        ]);
        await expect(activate()).resolves.toMatchObject({ status: 'ready' });
        expect((await store.read(site, key)).release?.sources[0].description).toBe(
            'No exports. · Exports CSV reports.',
        );
    });
});
