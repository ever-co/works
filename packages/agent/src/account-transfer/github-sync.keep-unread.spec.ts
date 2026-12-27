import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { UnreadPlace } from './export-unread-parts';
import type { ExportedWork } from './types';
import type { ExportedSkill, ExportedTask } from './agents-skills-tasks-types';
import { skillRow, taskRow } from './__tests__/agents-skills-tasks.fixture';
import { makeFolderSync, type FailedRead } from './__tests__/github-sync-folder.bench';

/**
 * GitHub Sync over a real folder: a part the export could not read keeps the copy an
 * earlier sync wrote, the commit names it, and the next sync that reads it writes it again.
 * Git is the only stand-in.
 */
describe('GitHubSyncService keeps the last copy of a part the export could not read', () => {
    let repoDir: string;

    beforeEach(() => {
        repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-keep-'));
    });

    afterEach(() => {
        fs.rmSync(repoDir, { recursive: true, force: true });
    });

    const makeSync = () => makeFolderSync(repoDir);

    function readRepoFile(...parts: string[]): any {
        return JSON.parse(fs.readFileSync(path.join(repoDir, ...parts), 'utf-8'));
    }

    function taskWithChat(title: string, bodies: string[]): ExportedTask {
        return {
            ...taskRow('T-5', title),
            chat: bodies.map((body, index) => ({
                authorType: 'user',
                authorId: 'user-1',
                body,
                createdAt: `2026-12-0${index + 1}T10:00:00.000Z`,
            })),
        } as unknown as ExportedTask;
    }

    const chatNotRead: FailedRead = {
        owner: 'Task T-5',
        part: 'its chat messages',
        place: { section: 'tasks', slug: 'T-5', field: 'chat' },
    };

    it("keeps a Task's chat from the last sync when the export could not read it", async () => {
        const { push } = makeSync();
        await push({ tasks: [taskWithChat('Book the room', ['Booked it.', 'For Friday.'])] });

        await push({ tasks: [taskWithChat('Book the big room', [])], failedReads: [chatNotRead] });

        const task = readRepoFile('tasks', 'T-5.json');
        expect(task.title).toBe('Book the big room');
        expect(task.chat.map((message: { body: string }) => message.body)).toEqual([
            'Booked it.',
            'For Friday.',
        ]);
    });

    it('names the part it kept in the commit and in the manifest', async () => {
        const { push } = makeSync();
        await push({ tasks: [taskWithChat('Book the room', ['Booked it.'])] });

        const message = await push({
            tasks: [taskWithChat('Book the room', [])],
            failedReads: [chatNotRead],
        });

        expect(message).toContain(
            '- Task T-5: exported without its chat messages, which could not be read',
        );
        expect(readRepoFile('manifest.json').notRead).toEqual([
            'Task T-5: exported without its chat messages, which could not be read',
        ]);
    });

    it('writes the chat again on the next sync that can read it', async () => {
        const { push } = makeSync();
        await push({ tasks: [taskWithChat('Book the room', ['Booked it.'])] });
        await push({ tasks: [taskWithChat('Book the room', [])], failedReads: [chatNotRead] });

        const message = await push({
            tasks: [taskWithChat('Book the room', ['Booked it.', 'Moved to Monday.'])],
        });

        expect(readRepoFile('tasks', 'T-5.json').chat).toHaveLength(2);
        expect(readRepoFile('manifest.json').notRead).toBeUndefined();
        expect(message).not.toContain('could not be read');
    });

    it('writes a chat the person emptied as empty', async () => {
        const { push } = makeSync();
        await push({ tasks: [taskWithChat('Book the room', ['Booked it.'])] });

        await push({ tasks: [taskWithChat('Book the room', [])] });

        expect(readRepoFile('tasks', 'T-5.json').chat).toEqual([]);
    });

    it("keeps a Skill's bindings and a comparison text from the last sync", async () => {
        const { push } = makeSync();
        const boundSkill = {
            ...skillRow('weekly-digest'),
            bindings: [
                {
                    targetType: 'agent',
                    targetSlug: 'scout',
                    priority: 0,
                    injectIntoAgent: true,
                    injectIntoGenerator: false,
                },
            ],
        } as ExportedSkill;
        const work = (markdown: string | undefined) =>
            ({
                slug: 'garden-tools',
                members: [],
                customDomains: [],
                workPlugins: [],
                comparisons: [{ slug: 'a-vs-b', title: 'A vs B', markdown }],
            }) as unknown as ExportedWork;
        await push({ skills: [boundSkill], works: [work('# A vs B')] });

        await push({
            skills: [{ ...boundSkill, title: 'Weekly digest', bindings: [] }],
            works: [work(undefined)],
            failedReads: [
                {
                    owner: 'Skill weekly-digest',
                    part: 'its bindings',
                    place: { section: 'skills', slug: 'weekly-digest', field: 'bindings' },
                },
                {
                    owner: 'Work garden-tools',
                    part: 'the text of its comparison a-vs-b',
                    place: { section: 'comparisons', workSlug: 'garden-tools', slug: 'a-vs-b' },
                },
            ],
        });

        const skill = readRepoFile('skills', 'weekly-digest.json');
        expect(skill.title).toBe('Weekly digest');
        expect(skill.bindings).toEqual(boundSkill.bindings);
        expect(readRepoFile('works', 'garden-tools', 'comparisons.json')).toEqual([
            { slug: 'a-vs-b', title: 'A vs B', markdown: '# A vs B' },
        ]);
    });

    it('writes the chat as the export gives it when the earlier copy holds an entry that is no message', async () => {
        const { push } = makeSync();
        await push({ tasks: [taskWithChat('Book the room', ['Booked it.'])] });
        const taskPath = path.join(repoDir, 'tasks', 'T-5.json');
        const edited = { ...readRepoFile('tasks', 'T-5.json'), chat: [null] };
        fs.writeFileSync(taskPath, JSON.stringify(edited), 'utf-8');

        await push({ tasks: [taskWithChat('Book the room', [])], failedReads: [chatNotRead] });

        expect(readRepoFile('tasks', 'T-5.json').chat).toEqual([]);
    });

    it.each([
        ['the chat', chatNotRead],
        [
            'only the count of older messages',
            {
                owner: 'Task T-5',
                part: 'the number of older chat messages it left out',
                place: { section: 'tasks', slug: 'T-5', field: 'chatMessagesLeftOut' },
            } as FailedRead,
        ],
    ])(
        'keeps the count of older chat messages when %s could not be read',
        async (_case, failed) => {
            const { push } = makeSync();
            await push({ tasks: [taskWithChat('Book the room', ['Booked it.'])] });
            const taskPath = path.join(repoDir, 'tasks', 'T-5.json');
            const earlier = { ...readRepoFile('tasks', 'T-5.json'), chatMessagesLeftOut: 7 };
            fs.writeFileSync(taskPath, JSON.stringify(earlier), 'utf-8');

            await push({
                tasks: [taskWithChat('Book the room', ['Booked it.'])],
                failedReads: [failed],
            });

            expect(readRepoFile('tasks', 'T-5.json').chatMessagesLeftOut).toBe(7);
        },
    );

    it('writes a part it could not read as the export gives it when no earlier copy exists', async () => {
        const { push } = makeSync();

        await push({ tasks: [taskWithChat('Book the room', [])], failedReads: [chatNotRead] });

        expect(readRepoFile('tasks', 'T-5.json').chat).toEqual([]);
    });

    function gardenWork(content: Record<string, unknown>): ExportedWork {
        return {
            slug: 'garden-tools',
            members: [],
            customDomains: [],
            workPlugins: [],
            items: [],
            categories: [],
            tags: [],
            collections: [],
            comparisons: [],
            ...content,
        } as unknown as ExportedWork;
    }

    const shadeTag = { id: 'shade', name: 'Shade' };
    const comparison = { slug: 'a-vs-b', title: 'A vs B', markdown: '# A vs B' };
    const template = { header: '# Garden tools', footer: '' };
    const schedule = { cadence: 'weekly', status: 'active' };
    const fullGardenWork = gardenWork({
        tags: [shadeTag],
        comparisons: [comparison],
        markdownTemplate: template,
        schedule,
    });

    function workPartNotRead(part: string, field: string): FailedRead {
        return {
            owner: 'Work garden-tools',
            part,
            place: { section: 'works', slug: 'garden-tools', field } as UnreadPlace,
        };
    }

    it('removes the file of a Work part the person emptied, so a restore does not bring it back', async () => {
        const { push, pull } = makeSync();
        await push({ works: [fullGardenWork] });

        await push({ works: [gardenWork({})] });

        expect(fs.readdirSync(path.join(repoDir, 'works', 'garden-tools')).sort()).toEqual([
            'config.json',
            'domains.json',
            'members.json',
            'plugins.json',
        ]);
        const restored = (await pull()).data.works[0];
        expect(restored.tags).toEqual([]);
        expect(restored.comparisons).toEqual([]);
        expect(restored.markdownTemplate).toBeUndefined();
        expect(restored.schedule).toBeUndefined();
    });

    it('keeps the file of a Work part the export could not read', async () => {
        const { push, pull } = makeSync();
        await push({ works: [fullGardenWork] });

        await push({
            works: [
                gardenWork({ comparisons: [comparison], markdownTemplate: template, schedule }),
            ],
            failedReads: [workPartNotRead('its tags', 'tags')],
        });

        expect(readRepoFile('works', 'garden-tools', 'tags.json')).toEqual([shadeTag]);
        expect((await pull()).data.works[0].tags).toEqual([shadeTag]);
    });

    it('keeps every content file of a Work whose repository could not be read', async () => {
        const { push } = makeSync();
        await push({ works: [fullGardenWork] });

        await push({
            works: [gardenWork({ schedule })],
            failedReads: [workPartNotRead('its content', 'content')],
        });

        expect(readRepoFile('works', 'garden-tools', 'tags.json')).toEqual([shadeTag]);
        expect(readRepoFile('works', 'garden-tools', 'comparisons.json')).toEqual([comparison]);
        expect(readRepoFile('works', 'garden-tools', 'markdown-template.json')).toEqual(template);
    });

    const emptyRepositoryLine =
        'Work garden-tools: its data repository holds no Work data now, the last copy was kept';

    it('keeps the content of a Work whose data repository holds no Work data now, and says so', async () => {
        const { push, pull } = makeSync();
        await push({ works: [fullGardenWork] });

        const message = await push({
            works: [gardenWork({ schedule })],
            emptyRepositories: ['garden-tools'],
        });

        expect(readRepoFile('works', 'garden-tools', 'tags.json')).toEqual([shadeTag]);
        expect(readRepoFile('works', 'garden-tools', 'comparisons.json')).toEqual([comparison]);
        expect(readRepoFile('works', 'garden-tools', 'markdown-template.json')).toEqual(template);
        expect(message).toContain(`- ${emptyRepositoryLine}`);
        expect(message).not.toContain('could not be read');
        expect(readRepoFile('manifest.json').keptCopies).toEqual([emptyRepositoryLine]);
        expect(readRepoFile('manifest.json').notRead).toBeUndefined();
        expect((await pull()).data.works[0].tags).toEqual([shadeTag]);
    });

    it('names no Work whose data repository holds no Work data when no copy was kept', async () => {
        const { push } = makeSync();

        const message = await push({
            works: [gardenWork({ schedule })],
            emptyRepositories: ['garden-tools'],
        });

        expect(message).not.toContain(emptyRepositoryLine);
        expect(readRepoFile('manifest.json').keptCopies).toBeUndefined();
        expect(readRepoFile('works', 'garden-tools', 'schedule.json')).toEqual(schedule);
    });

    it('never removes a file another Work of the account with the same short name wrote', async () => {
        const { push } = makeSync();
        const clubWork = { ...gardenWork({}), owner: 'garden-club' } as ExportedWork;

        await push({ works: [fullGardenWork, clubWork] });

        expect(readRepoFile('works', 'garden-tools', 'tags.json')).toEqual([shadeTag]);
        expect(readRepoFile('works', 'garden-tools', 'comparisons.json')).toEqual([comparison]);
        expect(readRepoFile('works', 'garden-tools', 'schedule.json')).toEqual(schedule);
    });
});
