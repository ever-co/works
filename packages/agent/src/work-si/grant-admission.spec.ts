import 'reflect-metadata';
import { WORK_SI_MODEL } from '@ever-works/contracts';
import { DataSource } from 'typeorm';
import type { User } from '../entities/user.entity';
import { WorkSiRelease } from '../entities/work-si-release.entity';
import { planWorkSi, type WorkSchema } from '../model-routing/model-route-planner.rules';
import { ReleaseStore } from './store';
import { WorkSiService } from './work-si.service';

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
let allowed: boolean;
let deny: WorkSchema | undefined;
let onView: () => void;
let onDispatch: () => void;
const requests: string[] = [];

function transport(url: string) {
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
    const content = JSON.stringify({ answer: 'It tracks time.', sources: ['clock'] });
    return Response.json({ model: WORK_SI_MODEL, choices: [{ message: { content } }] });
}

beforeEach(async () => {
    db = await new DataSource({
        type: 'better-sqlite3',
        database: ':memory:',
        entities: [WorkSiRelease],
        synchronize: true,
    }).initialize();
    store = new ReleaseStore(db);
    requests.length = 0;
    deny = undefined;
    allowed = true;
    onDispatch = jest.fn();
    onView = jest.fn();
    jest.spyOn(globalThis, 'fetch').mockImplementation((url) =>
        Promise.resolve(transport(String(url))),
    );
});

afterEach(async () => {
    process.env = original;
    jest.restoreAllMocks();
    if (db.isInitialized) await db.destroy();
});

async function publish(evidence = true, duplicate?: string) {
    const schemas = ['directory-answer-v1', 'directory-draft-v1'];
    if (evidence) schemas.push('public-evidence-v1');
    const assignment = {
        workId: work.id,
        userId: work.userId,
        tenantId: work.tenantId,
        organizationId: work.organizationId,
        epoch: 1,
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
            ensureCanManageMembers: () => Promise.resolve({ work }),
            ensureCanView: () => {
                onView();
                return allowed
                    ? Promise.resolve({ work })
                    : Promise.reject(new Error('Membership withdrawn'));
            },
        } as never,
        {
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
    await expect(consult()).rejects.toThrow();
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
        await expect(consult()).rejects.toThrow();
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
