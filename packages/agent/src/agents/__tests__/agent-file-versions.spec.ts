import { DataSource } from 'typeorm';
import { ENTITIES } from '../../database/_entities-inventory';
import { ContextFileRevision } from '../../entities/context-file-revision.entity';
import { ContextFileRevisionRepository } from '../../database/repositories/context-file-revision.repository';
import type { AgentRepository } from '../../database/repositories/agent.repository';
import type { Agent } from '../../entities/agent.entity';
import { AgentFileService } from '../agent-file.service';
import { ContextFileHistoryService } from '../context-file-history.service';

const SARA = '11111111-1111-4111-8111-111111111111';
const AGENT = '22222222-2222-4222-8222-222222222222';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const START = new Date('2026-12-28T09:00:00.000Z');
const REAL_TIMERS: Array<'nextTick' | 'setImmediate' | 'setTimeout' | 'clearTimeout'> = [
    'nextTick',
    'setImmediate',
    'setTimeout',
    'clearTimeout',
];
const LONG_TEXT = 'I answer customers in one short, friendly paragraph. '.repeat(8);

/** One Agent row with the compare-and-set of the real repository. */
function agentsWith(agent: Partial<Agent>) {
    const row = { id: AGENT, userId: SARA, slug: 'scout', contentHash: null, ...agent } as Agent;
    const repository = {
        findByIdAndUser: async (id: string, userId: string) => {
            const found = id === row.id && userId === row.userId;
            return found ? { ...row } : null;
        },
        updateByIdIfContentHash: async (_id: string, expected: string, next: Partial<Agent>) => {
            if ((row.contentHash ?? '') !== expected) return false;
            Object.assign(row, next, { updatedAt: new Date() });
            return true;
        },
        updateById: async (_id: string, next: Partial<Agent>) => {
            Object.assign(row, next, { updatedAt: new Date() });
        },
    };
    return { row, repository: repository as unknown as AgentRepository };
}

describe('AgentFileService: earlier versions of a file', () => {
    let dataSource: DataSource;
    let files: AgentFileService;
    let row: Agent;

    const save = (body: string, actor?: 'user' | 'agent') =>
        files.write({ userId: SARA, agentId: AGENT, name: 'SOUL.md', body, actor });
    const list = async () => (await files.listVersions(SARA, AGENT, 'SOUL.md')).data;
    const textOf = async (id: string) => (await files.readVersion(SARA, AGENT, 'SOUL.md', id)).body;
    const texts = async () => Promise.all((await list()).map((version) => textOf(version.id)));
    const wait = (ms: number) => jest.setSystemTime(Date.now() + ms);

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        // After the tables: TypeORM knows a date column by the real `Date`.
        jest.useFakeTimers({ now: START, doNotFake: REAL_TIMERS });
        const agents = agentsWith({
            soulMd: LONG_TEXT,
            contentHash: 'before',
            updatedAt: new Date(START.getTime() - DAY),
        });
        row = agents.row;
        const revisions = new ContextFileRevisionRepository(
            dataSource.getRepository(ContextFileRevision),
        );
        const history = new ContextFileHistoryService(revisions);
        files = new AgentFileService(agents.repository, undefined, history);
    });

    afterEach(async () => {
        jest.useRealTimers();
        await dataSource.destroy();
    });

    it('keeps the text that was there before versions were kept', async () => {
        await save(`${LONG_TEXT}I never promise a date.`);

        expect(await texts()).toEqual([`${LONG_TEXT}I never promise a date.`, LONG_TEXT]);
        const [now, before] = await list();
        expect(now).toMatchObject({ authorKind: 'user', byYou: true, current: true });
        expect(before).toMatchObject({ authorKind: 'system', byYou: false, current: false });
        expect(before.savedAt).toBe('2026-12-27T09:00:00.000Z');
    });

    it('joins the quick saves of one person, until ten minutes are over', async () => {
        await save(`${LONG_TEXT}One.`);
        wait(5 * MINUTE);
        await save(`${LONG_TEXT}One. Two.`);
        expect(await texts()).toEqual([`${LONG_TEXT}One. Two.`, LONG_TEXT]);

        wait(6 * MINUTE);
        await save(`${LONG_TEXT}One. Two. Three.`);
        expect(await list()).toHaveLength(3);
    });

    it('never joins a save that takes the text away, or one of the Agent', async () => {
        await save(`${LONG_TEXT}One.`);
        wait(MINUTE);
        await save('');
        expect(await texts()).toEqual(['', `${LONG_TEXT}One.`, LONG_TEXT]);

        wait(MINUTE);
        await save('Rewritten by the Agent.', 'agent');
        const [newest] = await list();
        expect(newest).toMatchObject({ authorKind: 'agent', byYou: false, current: true });
        expect(await list()).toHaveLength(4);
    });

    it('keeps the text a person decided against, also a new one of their own', async () => {
        await save(`${LONG_TEXT}From my other window.`);
        wait(MINUTE);
        await files.write({
            userId: SARA,
            agentId: AGENT,
            name: 'SOUL.md',
            body: `${LONG_TEXT}From this one.`,
            keepReplaced: true,
        });

        expect(await texts()).toEqual([
            `${LONG_TEXT}From this one.`,
            `${LONG_TEXT}From my other window.`,
            LONG_TEXT,
        ]);
    });

    it('restores an earlier text as a new version, so the way back stays open', async () => {
        await save('Short.');
        wait(MINUTE);
        const [, before] = await list();
        const replacedHash = row.contentHash;
        const restored = await files.restoreVersion({
            userId: SARA,
            agentId: AGENT,
            name: 'SOUL.md',
            versionId: before.id,
        });

        expect(restored).toEqual({ body: LONG_TEXT, newHash: row.contentHash, replacedHash });
        expect(row.soulMd).toBe(LONG_TEXT);
        expect(await texts()).toEqual([LONG_TEXT, 'Short.', LONG_TEXT]);
        expect((await list()).map((version) => version.current)).toEqual([true, false, false]);
    });

    it('keeps a text aside without changing the file', async () => {
        const mine = {
            userId: SARA,
            agentId: AGENT,
            name: 'SOUL.md' as const,
            body: 'My half page.',
        };
        await files.keepVersionAside(mine);
        await files.keepVersionAside(mine);

        expect(row.soulMd).toBe(LONG_TEXT);
        expect(await texts()).toEqual(['My half page.']);
        expect((await list())[0].current).toBe(false);
    });

    it('keeps the newest twenty, and everything younger than thirty days', async () => {
        for (let n = 1; n <= 25; n += 1) {
            await save(`Version ${n}`);
            wait(11 * MINUTE);
        }
        expect((await files.listVersions(SARA, AGENT, 'SOUL.md')).meta.total).toBe(26);

        wait(31 * DAY);
        await save('A month later');
        const page = await files.listVersions(SARA, AGENT, 'SOUL.md', { limit: 50 });
        expect(page.meta.total).toBe(20);
        expect(await textOf(page.data[19].id)).toBe('Version 7');
    });

    it('shows a version only for its own file and its own owner', async () => {
        await save('Short.');
        const [version] = await list();
        await expect(files.readVersion(SARA, AGENT, 'TOOLS.md', version.id)).rejects.toThrow(
            /not kept/,
        );
        const karl = '33333333-3333-4333-8333-333333333333';
        await expect(files.listVersions(karl, AGENT, 'SOUL.md')).rejects.toThrow(/not found/);
    });
});
