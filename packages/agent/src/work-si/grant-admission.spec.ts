import 'reflect-metadata';
import { WORK_SI_MODEL } from '@ever-works/contracts';
import { DataSource } from 'typeorm';
import type { User } from '../entities/user.entity';
import { WorkSiProposal } from '../entities/work-si-proposal.entity';
import { WorkSiRelease } from '../entities/work-si-release.entity';
import { planWorkSi, type WorkSchema } from '../model-routing/model-route-planner.rules';
import { ReleaseStore } from './store';
import { WorkSiService } from './work-si.service';
import * as similarity from './hybrid';

jest.mock('../database/repositories/work.repository', () => ({ WorkRepository: jest.fn() }));
jest.mock('../services/work-ownership.service', () => ({ WorkOwnershipService: jest.fn() }));
jest.mock('../generators/data-generator/data-generator.service', () => ({
    DataGeneratorService: jest.fn(),
}));

const original = process.env;
const actor = { id: 'manager' } as User;
const origin = 'https://directory.example.com';
const endpoint = 'https://api.example.com/api/work-si/ask';
const gateway = 'http://127.0.0.1:7311';
const profileKey = 'WORK_SI_TOKEN_PILOT';
const globalKey = 'WORK_SI_GLOBAL_PILOT';
const evidenceKey = 'WORK_SI_EVIDENCE_PILOT';
const work = {
    id: 'directory',
    userId: 'owner',
    tenantId: 'tenant',
    organizationId: 'org',
    kind: 'directory',
    websiteTemplateId: 'classic',
    configCache: { aiChat: { enabled: true, connection: 'work-si', endpoint } },
};
const question = 'Clock';
let db: DataSource;
let store: ReleaseStore;
let service: WorkSiService;
let releaseId: string;
let visibleWork: typeof work;
let allowed: boolean;
let deny: WorkSchema | undefined;
let onView: () => void;
let onDispatch: () => void;
const requests: string[] = [];

function transport(url: string, input: RequestInit | undefined) {
    if (url.startsWith(gateway + '/v1/model-deployments')) {
        return Response.json({ id: 'pilot', status: 'ready', model: WORK_SI_MODEL });
    }
    requests.push(url);
    onDispatch();
    if (url === gateway + '/v1/global/questions') {
        return Response.json({
            release: releaseId,
            evidence: [{ id: 'clock', text: 'Clock — Tracks time', url: origin + '/item/clock' }],
        });
    }
    if (url !== gateway + '/v1/chat/completions') throw new Error('Unexpected request');
    const draft = JSON.parse(String(input?.body)).work_call.schema === 'directory-draft-v1';
    const content = JSON.stringify(
        draft
            ? { name: 'Timer', description: 'Timer helps people record working hours.' }
            : { answer: 'It tracks time.', sources: ['clock'] },
    );
    return Response.json({ model: WORK_SI_MODEL, choices: [{ message: { content } }] });
}

beforeEach(async () => {
    db = await new DataSource({
        type: 'better-sqlite3',
        database: ':memory:',
        entities: [WorkSiRelease, WorkSiProposal],
        synchronize: true,
    }).initialize();
    store = new ReleaseStore(db);
    requests.length = 0;
    deny = undefined;
    allowed = true;
    visibleWork = work;
    onDispatch = jest.fn();
    onView = jest.fn();
    jest.spyOn(globalThis, 'fetch').mockImplementation((url, input) =>
        Promise.resolve(transport(String(url), input)),
    );
});

afterEach(async () => {
    process.env = original;
    jest.restoreAllMocks();
    if (db.isInitialized) await db.destroy();
});

async function publish(
    evidence = true,
    duplicate?: string,
    retrieval: similarity.RetrievalMode = 'lexical',
) {
    const schemas = ['directory-answer-v1', 'directory-draft-v1'];
    if (evidence) schemas.push('public-evidence-v1');
    const assignment = {
        workId: work.id,
        userId: work.userId,
        tenantId: work.tenantId,
        organizationId: work.organizationId,
        epoch: 1,
        retrieval,
        origin,
        endpoint,
        limit: 5,
        payer: 'workspace',
        globalTokenEnv: globalKey,
        evidenceTokenEnv: evidenceKey,
        profiles: [
            {
                id: 'pilot',
                label: 'Pilot',
                gateway,
                tokenEnv: profileKey,
                workPolicy: { payer: 'workspace', schemas },
            },
        ],
    };
    const entries = [assignment];
    if (duplicate)
        entries.push({
            ...assignment,
            workId: 'other',
            origin: 'https://other.example.com',
            globalTokenEnv: duplicate === globalKey ? globalKey : 'WORK_SI_GLOBAL_OTHER',
            evidenceTokenEnv: duplicate === evidenceKey ? evidenceKey : 'WORK_SI_EVIDENCE_OTHER',
            profiles: [{ ...assignment.profiles[0], tokenEnv: 'WORK_SI_TOKEN_OTHER' }],
        });
    process.env = {
        ...original,
        WORK_SI_ENABLED: 'true',
        WORK_SI_SIGNING_KEY: 's'.repeat(40),
        WORK_SI_PUBLIC_BINDINGS: JSON.stringify(entries),
        [profileKey]: 't'.repeat(40),
        [globalKey]: 'g'.repeat(40),
        [evidenceKey]: 'e'.repeat(40),
    };
    service = new WorkSiService(
        { findByIdForAccess: () => Promise.resolve(work) } as never,
        {
            ensureCanEdit: () => Promise.resolve({ work }),
            ensureCanManageMembers: () => Promise.resolve({ work }),
            ensureCanView: () => {
                onView();
                return allowed
                    ? Promise.resolve({ work: visibleWork })
                    : Promise.reject(new Error('Membership withdrawn'));
            },
        } as never,
        {
            generateReviewedItem: (
                workId: string,
                memberId: string,
                pipeline: string,
                tool: (repair: boolean) => Promise<boolean>,
            ) => {
                expect([workId, memberId, pipeline]).toEqual([
                    work.id,
                    actor.id,
                    'standard-pipeline',
                ]);
                return tool(false);
            },
            getItems: () =>
                Promise.resolve([{ slug: 'clock', name: 'Clock', description: 'Tracks time' }]),
        } as never,
        store,
        { planWorkSi: (route) => route.schema !== deny && planWorkSi(route) },
    );
    const { digest } = await service.preview(work.id, actor);
    await service.activate(work.id, actor, {
        digest,
        revision: 0,
        profile: 'pilot',
        slugs: ['clock'],
    });
    releaseId = (await service.consultation(work.id, actor)).releaseId;
    expect(requests).toEqual([]);
}

const consult = () => service.consult(work.id, actor, { question });
const member = (target: 'work' | 'global') =>
    service.memberQuestion(work.id, actor, { target, releaseId, question });
const calls = async () =>
    (await db.getRepository(WorkSiRelease).findOneByOrFail({ workId: work.id })).calls;

async function expectUnavailable() {
    await expect(service.consultation(work.id, actor)).resolves.toMatchObject({ global: false });
    await expect(member('global')).rejects.toThrow();
    await expect(consult()).rejects.toThrow();
    expect(requests).toEqual([]);
    expect(await calls()).toBe(0);
}

it.each([profileKey, globalKey, evidenceKey])(
    'checks current %s before spending a slot and on replay',
    async (key) => {
        await publish();
        await expect(service.consultation(work.id, actor)).resolves.toMatchObject({ global: true });
        process.env[key] = '';
        await expectUnavailable();
        if (key === profileKey) {
            await expect(service.visitor(origin, { question })).rejects.toThrow();
            await expect(member('work')).rejects.toThrow();
            expect(await calls()).toBe(0);
        }
        process.env[key] = 'r'.repeat(40);
        await expect(member('global')).resolves.toMatchObject({ answer: 'Clock — Tracks time' });
        expect(requests).toEqual([gateway + '/v1/global/questions']);
        expect(await calls()).toBe(1);
    },
);

it('checks the actual profile schema without disabling a separate Work-only question', async () => {
    await publish(false);
    await expectUnavailable();
    await expect(member('work')).resolves.toMatchObject({ work_si_release: releaseId });
    expect(requests).toEqual([gateway + '/v1/chat/completions']);
});

it.each([globalKey, evidenceKey])('denies a %s grant assigned to two directories', async (key) => {
    await publish(true, key);
    await expectUnavailable();
});

it('denies reused or unusable delegation grants', async () => {
    await publish();
    for (const token of [
        'short',
        ' '.repeat(40),
        process.env[profileKey],
        process.env[globalKey],
    ]) {
        process.env[evidenceKey] = token;
        await expectUnavailable();
    }
});

it('accepts profile and question grants stored with a final line break', async () => {
    await publish();
    process.env[profileKey] = 't'.repeat(40) + '\n';
    process.env[globalKey] = 'g'.repeat(40) + '\n';
    await expect(service.visitor(origin, { question })).resolves.toMatchObject({
        work_si_release: releaseId,
    });
    await expect(member('work')).resolves.toMatchObject({ work_si_release: releaseId });
    await expect(member('global')).resolves.toMatchObject({ work_si_release: releaseId });
    expect(await calls()).toBe(3);
});

it('still treats two copies of one grant as reused when only a line break differs', async () => {
    await publish();
    process.env[globalKey] = 't'.repeat(40) + '\n';
    await expectUnavailable();
});

it('honors a denied planner decision independently of the configured schemas', async () => {
    await publish();
    deny = 'public-evidence-v1';
    await expectUnavailable();
});

it('rechecks after an asynchronous Work lookup and before reserving', async () => {
    await publish();
    const read = store.read.bind(store);
    jest.spyOn(store, 'read').mockImplementationOnce(async (...args) => {
        const head = await read(...args);
        process.env[evidenceKey] = '';
        return head;
    });
    await expect(consult()).rejects.toMatchObject({ status: 404 });
    expect(await calls()).toBe(0);
    expect(requests).toEqual([]);
});

it.each(['grant', 'planner'])(
    'stops before dispatch when the %s changes during reservation',
    async (change) => {
        await publish();
        const reserve = store.reserve.bind(store);
        jest.spyOn(store, 'reserve').mockImplementationOnce(async (...args) => {
            await reserve(...args);
            if (change === 'grant') process.env[evidenceKey] = 'r'.repeat(40);
            else deny = 'public-evidence-v1';
        });
        await expect(consult()).rejects.toMatchObject({ status: change === 'grant' ? 404 : 503 });
        expect(requests).toEqual([]);
        expect(await calls()).toBe(1);
    },
);

it.each(['work', 'global'] as const)(
    'suppresses a late %s reply and refuses replay without fallback',
    async (target) => {
        await publish();
        onDispatch = () => {
            process.env[target === 'global' ? evidenceKey : profileKey] = '';
        };
        await expect(member(target)).rejects.toThrow();
        await expect(member(target)).rejects.toThrow();
        expect(requests).toEqual([
            gateway + (target === 'global' ? '/v1/global/questions' : '/v1/chat/completions'),
        ]);
        expect(await calls()).toBe(1);
    },
);

it.each(['work', 'global'] as const)(
    'rechecks the actor before a %s reservation if access changed during the release read',
    async (target) => {
        await publish();
        const read = store.read.bind(store);
        jest.spyOn(store, 'read').mockImplementationOnce(async (...args) => {
            const head = await read(...args);
            allowed = false;
            return head;
        });
        await expect(member(target)).rejects.toThrow();
        expect(requests).toEqual([]);
        expect(await calls()).toBe(0);
    },
);

it.each(['work', 'global'] as const)(
    'rechecks the actor after a %s reservation and refuses replay',
    async (target) => {
        await publish();
        const reserve = store.reserve.bind(store);
        jest.spyOn(store, 'reserve').mockImplementationOnce(async (...args) => {
            await reserve(...args);
            allowed = false;
        });
        await expect(member(target)).rejects.toThrow();
        await expect(member(target)).rejects.toThrow();
        expect(requests).toEqual([]);
        expect(await calls()).toBe(1);
    },
);

it('blocks a locally authorized direct consultation if the member lost access before dispatch', async () => {
    await publish();
    const read = store.read.bind(store);
    jest.spyOn(store, 'read').mockImplementationOnce(async (...args) => {
        const head = await read(...args);
        allowed = false;
        return head;
    });
    await expect(consult()).rejects.toThrow();
    expect(requests).toEqual([]);
    expect(await calls()).toBe(0);
});

it('does not advertise a grant removed during the last access check', async () => {
    await publish();
    let views = 0;
    onView = () => {
        if (++views === 2) process.env[evidenceKey] = '';
    };
    await expect(service.consultation(work.id, actor)).resolves.toMatchObject({ global: false });
    expect(views).toBe(2);
    expect(await calls()).toBe(0);
    expect(requests).toEqual([]);
});

it('refuses a response when the member loses access after dispatch', async () => {
    await publish();
    onDispatch = () => {
        allowed = false;
    };
    await expect(member('global')).rejects.toThrow();
    expect(requests).toEqual([gateway + '/v1/global/questions']);
    expect(await calls()).toBe(1);
});

it.each([globalKey, evidenceKey])(
    'checks the %s value even when an alias uses a different name',
    async (key) => {
        await publish(true, 'alias');
        process.env[key === globalKey ? 'WORK_SI_GLOBAL_OTHER' : 'WORK_SI_EVIDENCE_OTHER'] =
            process.env[key];
        await expectUnavailable();
    },
);

it('stops a joint request when the last membership read points at a different owner', async () => {
    await publish();
    const reserve = store.reserve.bind(store);
    jest.spyOn(store, 'reserve').mockImplementationOnce(async (...args) => {
        await reserve(...args);
        visibleWork = { ...work, userId: 'new-owner' };
    });
    await expect(member('global')).rejects.toMatchObject({ status: 404 });
    expect(requests).toEqual([]);
    expect(await calls()).toBe(1);
});

it('charges one visitor slot for a dispatched request but returns no answer after withdrawal', async () => {
    await publish();
    onDispatch = () => {
        process.env[profileKey] = '';
    };
    await expect(service.visitor(origin, { question })).rejects.toMatchObject({ status: 404 });
    await expect(service.visitor(origin, { question })).rejects.toMatchObject({ status: 404 });
    expect(requests).toEqual([gateway + '/v1/chat/completions']);
    expect(await calls()).toBe(1);
});

it('retains the dispatched draft slot without storing a selection or retrying under another pipeline', async () => {
    await publish();
    const request = {
        releaseId,
        url: 'https://timer.example.com',
        excerpt: 'Timer helps people record working hours. It works offline.',
    };
    onDispatch = () => {
        process.env[profileKey] = '';
    };
    await expect(service.draft(work.id, actor, request)).rejects.toMatchObject({ status: 404 });
    await expect(
        service.draft(work.id, actor, { ...request, pipeline: 'agent-pipeline' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await db.getRepository(WorkSiProposal).find()).toEqual([
        expect.objectContaining({ state: 'failed', selection: '' }),
    ]);
    expect(requests).toEqual([gateway + '/v1/chat/completions']);
    expect(await calls()).toBe(1);
});

it('accepts a current draft with one scoped provider call', async () => {
    await publish();
    await expect(
        service.draft(work.id, actor, {
            releaseId,
            url: 'https://timer.example.com',
            excerpt: 'Timer helps people record working hours. It works offline.',
        }),
    ).resolves.toMatchObject({ item: { name: 'Timer' } });
    expect(requests).toEqual([gateway + '/v1/chat/completions']);
    expect(await calls()).toBe(1);
});

function rankingOutage() {
    return jest.spyOn(similarity, 'hybridRank').mockImplementation(() => {
        throw new Error('Local similarity unavailable');
    });
}

it('keeps only the approved lexical matches when optional local similarity fails', async () => {
    await publish(true, undefined, 'hybrid');
    const scorer = rankingOutage();
    await expect(service.visitor(origin, { question })).resolves.toMatchObject({
        claims: [{ source: 'clock' }],
    });
    expect(scorer).toHaveBeenCalledTimes(1);
    expect(await calls()).toBe(1);
    expect(requests).toEqual([gateway + '/v1/chat/completions']);
});

it('abstains without a reservation or dispatch when the failed ranker has no lexical support', async () => {
    await publish(true, undefined, 'hybrid');
    const scorer = rankingOutage();
    const input = { question: 'Calendars' };
    const refusal = {
        work_si_release: releaseId,
        answer: 'The published directory does not have enough evidence to answer this question.',
        claims: [],
    };
    await expect(service.visitor(origin, input)).resolves.toEqual(refusal);
    await expect(service.consult(work.id, actor, input)).resolves.toEqual(refusal);
    await expect(
        service.publicEvidence('Bearer ' + process.env[evidenceKey], {
            ...input,
            release: releaseId,
        }),
    ).resolves.toEqual({
        release: releaseId,
        audience: 'public',
        evidence: [],
    });
    expect(scorer).toHaveBeenCalledTimes(3);
    expect(await calls()).toBe(0);
    expect(requests).toEqual([]);
});

it('never lets a failed optional ranker bypass grant or membership checks', async () => {
    await publish(true, undefined, 'hybrid');
    rankingOutage();
    const input = { question: 'Calendars' };
    const read = store.read.bind(store);
    let observations = 0;
    jest.spyOn(store, 'read').mockImplementation(async (binding, key) => {
        const head = await read(binding, key);
        if (++observations === 2) process.env[profileKey] = '';
        return head;
    });
    await expect(service.visitor(origin, input)).rejects.toMatchObject({ status: 404 });
    expect(observations).toBeGreaterThanOrEqual(2);
    process.env[profileKey] = 't'.repeat(40);
    let checks = 0;
    onView = () => {
        if (++checks === 2) allowed = false;
    };
    await expect(service.consult(work.id, actor, input)).rejects.toThrow();
    expect(checks).toBe(2);
    expect(await calls()).toBe(0);
    expect(requests).toEqual([]);
});
