import { AgentsSkillsTasksExportService } from './agents-skills-tasks-export.service';
import { ExportUnreadParts } from './export-unread-parts';
import { restoredCommentBody } from './restored-task';

function makeSvc(over: any = {}) {
    const agents = {
        findByUserIdScoped: jest.fn().mockResolvedValue({ rows: [], total: 0 }),
        findById: jest.fn().mockResolvedValue(null),
    };
    const agentExport = { exportOne: jest.fn() };
    const skills = { findByUserIdFiltered: jest.fn().mockResolvedValue({ rows: [], total: 0 }) };
    const bindings = { findBySkillId: jest.fn().mockResolvedValue([]) };
    const tasks = { findByUserIdFiltered: jest.fn().mockResolvedValue({ rows: [], total: 0 }) };
    const assignees = { findByTaskId: jest.fn().mockResolvedValue([]) };
    const reviewers = { findByTaskId: jest.fn().mockResolvedValue([]) };
    const approvers = { findByTaskId: jest.fn().mockResolvedValue([]) };
    const chat = {
        findNewestByTaskId: jest.fn().mockResolvedValue([]),
        countByTaskId: jest.fn().mockResolvedValue(0),
    };
    const skillFiles = { findBySkillId: jest.fn().mockResolvedValue([]) };
    const users = { findById: jest.fn().mockResolvedValue(null) };
    const deps = {
        agents,
        agentExport,
        skills,
        bindings,
        tasks,
        assignees,
        reviewers,
        approvers,
        chat,
        skillFiles,
        users,
        ...over,
    };
    const svc = new AgentsSkillsTasksExportService(
        deps.agents,
        deps.agentExport as any,
        deps.skills,
        deps.bindings,
        deps.tasks,
        deps.assignees,
        deps.reviewers,
        deps.approvers,
        deps.chat,
        deps.skillFiles,
        deps.users,
    );
    return { svc, ...deps };
}

describe('AgentsSkillsTasksExportService.exportTail', () => {
    it('returns empty tail when no toggles are set', async () => {
        const { svc } = makeSvc();
        const tail = await svc.exportTail('u1');
        expect(tail).toEqual({});
    });

    it('skips features when their toggle is false', async () => {
        const { svc, agents, skills, tasks } = makeSvc();
        await svc.exportTail('u1', {
            includeAgents: false,
            includeSkills: false,
            includeTasks: false,
        });
        expect(agents.findByUserIdScoped).not.toHaveBeenCalled();
        expect(skills.findByUserIdFiltered).not.toHaveBeenCalled();
        expect(tasks.findByUserIdFiltered).not.toHaveBeenCalled();
    });

    it('exports Agents when toggle is true — uses AgentExportService.exportOne', async () => {
        const { svc, agents, agentExport } = makeSvc();
        agents.findByUserIdScoped.mockResolvedValueOnce({
            rows: [{ id: 'a1' }, { id: 'a2' }],
            total: 2,
        });
        agentExport.exportOne.mockResolvedValue({
            version: 1,
            identity: { name: 'X', slug: 'x', title: null, capabilities: null, scope: 'tenant' },
        });
        const tail = await svc.exportTail('u1', { includeAgents: true });
        expect(tail.agents).toHaveLength(2);
        expect(tail.agents?.[0].__kind).toBe('agent');
        expect(agentExport.exportOne).toHaveBeenCalledTimes(2);
    });

    it('exports Skills with bindings, normalizing targetId → targetSlug for non-tenant types', async () => {
        const { svc, skills, bindings } = makeSvc();
        skills.findByUserIdFiltered.mockResolvedValueOnce({
            rows: [
                {
                    id: 's1',
                    ownerType: 'tenant',
                    ownerId: 'u1',
                    slug: 'cron',
                    title: 'Cron',
                    description: 'd',
                    frontmatter: { name: 'cron', description: 'd' },
                    instructionsMd: '# UTC',
                    sourceCatalogSlug: null,
                    sourceCatalogVersion: null,
                    version: '1.0.0',
                },
            ],
            total: 1,
        });
        bindings.findBySkillId.mockResolvedValueOnce([
            {
                targetType: 'tenant',
                targetId: null,
                priority: 100,
                injectIntoAgent: true,
                injectIntoGenerator: false,
            },
            {
                targetType: 'agent',
                targetId: 'agent-a',
                priority: 50,
                injectIntoAgent: true,
                injectIntoGenerator: false,
            },
        ]);
        const tail = await svc.exportTail('u1', { includeSkills: true });
        expect(tail.skills).toHaveLength(1);
        const bindingsOut = tail.skills![0].bindings;
        expect(bindingsOut[0].targetSlug).toBeNull();
        expect(bindingsOut[1].targetSlug).toBe('agent-a');
    });

    it('exports invocationSlug + companion-file metadata on each skill (skill files feature)', async () => {
        const { svc, skills, skillFiles } = makeSvc();
        skills.findByUserIdFiltered.mockResolvedValueOnce({
            rows: [
                {
                    id: 's1',
                    ownerType: 'tenant',
                    ownerId: 'u1',
                    slug: 'cron',
                    title: 'Cron',
                    description: 'd',
                    frontmatter: { name: 'cron', description: 'd' },
                    instructionsMd: '# UTC',
                    sourceCatalogSlug: null,
                    sourceCatalogVersion: null,
                    version: '1.0.0',
                    invocationSlug: 'cron',
                },
            ],
            total: 1,
        });
        skillFiles.findBySkillId.mockResolvedValueOnce([
            {
                uploadId: 'a'.repeat(64),
                filename: 'tz.md',
                kind: 'reference',
                sizeBytes: 128,
                mime: 'text/markdown',
                // Extra row-only columns must NOT leak into the envelope.
                id: 'f1',
                skillId: 's1',
                userId: 'u1',
            },
        ]);
        const tail = await svc.exportTail('u1', { includeSkills: true });
        expect(tail.skills![0].invocationSlug).toBe('cron');
        expect(tail.skills![0].files).toEqual([
            {
                uploadId: 'a'.repeat(64),
                filename: 'tz.md',
                kind: 'reference',
                sizeBytes: 128,
                mime: 'text/markdown',
            },
        ]);
        expect(skillFiles.findBySkillId).toHaveBeenCalledWith('s1', 'u1');
    });

    it('marks a Skill nobody accepted yet and leaves out one that is still being written', async () => {
        const { svc, skills } = makeSvc();
        const row = { id: 's1', ownerType: 'tenant', slug: 'refunds', title: 'Refunds' };
        const written = { ...row, contentHash: 'abc', reviewState: 'proposed' };
        const accepted = { ...row, id: 's2', slug: 'cron', contentHash: 'def', reviewState: null };
        const empty = {
            ...row,
            id: 's3',
            contentHash: 'draft:writing:1:ab',
            reviewState: 'proposed',
        };
        skills.findByUserIdFiltered.mockResolvedValueOnce({
            rows: [written, accepted, empty],
            total: 3,
        });
        const tail = await svc.exportTail('u1', { includeSkills: true });
        expect(tail.skills!.map(({ slug, awaitsReview }) => [slug, awaitsReview])).toEqual([
            ['refunds', true],
            ['cron', undefined],
        ]);
    });

    it('exports skills without files/invocationSlug as null/[] (older rows)', async () => {
        const { svc, skills } = makeSvc();
        skills.findByUserIdFiltered.mockResolvedValueOnce({
            rows: [
                {
                    id: 's1',
                    ownerType: 'tenant',
                    ownerId: 'u1',
                    slug: 'plain',
                    title: 'Plain',
                    description: 'd',
                    frontmatter: {},
                    instructionsMd: 'x',
                    sourceCatalogSlug: null,
                    sourceCatalogVersion: null,
                    version: '1.0.0',
                },
            ],
            total: 1,
        });
        const tail = await svc.exportTail('u1', { includeSkills: true });
        expect(tail.skills![0].invocationSlug).toBeNull();
        expect(tail.skills![0].files).toEqual([]);
    });

    it('exports Tasks and rewrites parentTaskId → parentTaskSlug', async () => {
        const { svc, tasks } = makeSvc();
        tasks.findByUserIdFiltered.mockResolvedValueOnce({
            rows: [
                {
                    id: 't1',
                    slug: 'T-1',
                    title: 'parent',
                    description: null,
                    status: 'todo',
                    priority: 'p3',
                    labels: null,
                    missionId: null,
                    ideaId: null,
                    workId: null,
                    parentTaskId: null,
                    isRecurring: false,
                    recurrenceRule: null,
                    recurrenceTimezone: null,
                    recurrenceEndsAt: null,
                    recurrenceMaxOccurrences: null,
                    parentRecurringTaskId: null,
                    requireAllApprovers: true,
                    createdAt: new Date(),
                    startedAt: null,
                    completedAt: null,
                },
                {
                    id: 't2',
                    slug: 'T-2',
                    title: 'child',
                    description: null,
                    status: 'backlog',
                    priority: 'p3',
                    labels: null,
                    missionId: null,
                    ideaId: null,
                    workId: null,
                    parentTaskId: 't1',
                    isRecurring: false,
                    recurrenceRule: null,
                    recurrenceTimezone: null,
                    recurrenceEndsAt: null,
                    recurrenceMaxOccurrences: null,
                    parentRecurringTaskId: null,
                    requireAllApprovers: true,
                    createdAt: new Date(),
                    startedAt: null,
                    completedAt: null,
                },
            ],
            total: 2,
        });
        const tail = await svc.exportTail('u1', { includeTasks: true });
        expect(tail.tasks).toHaveLength(2);
        const child = tail.tasks!.find((t) => t.slug === 'T-2')!;
        expect(child.parentTaskSlug).toBe('T-1');
    });

    /**
     * Account-transfer whitelist sweep — Task isolation + quality-gate
     * settings. These are user-authored settings and previously did NOT
     * round-trip, so an export/import silently reset a Task that opted
     * into isolation or curated its own acceptance checks.
     *
     * The BRANCH columns are the deliberate counterpart: they name a git
     * ref, base commit and PR inside the exporting account's repository,
     * so replaying them would point the imported Task at someone else's
     * branch. They must stay out of the envelope.
     */
    it('exports Task isolation + gate settings, and never the branch/run state', async () => {
        const { svc, tasks } = makeSvc();
        const checks = [
            { id: 'build', name: 'Build', kind: 'build', command: 'pnpm build', required: true },
        ];
        tasks.findByUserIdFiltered.mockResolvedValueOnce({
            rows: [
                {
                    id: 't1',
                    slug: 'T-1',
                    title: 'gated',
                    description: null,
                    status: 'todo',
                    priority: 'p3',
                    labels: null,
                    missionId: null,
                    ideaId: null,
                    workId: null,
                    parentTaskId: null,
                    isRecurring: false,
                    recurrenceRule: null,
                    recurrenceTimezone: null,
                    recurrenceEndsAt: null,
                    recurrenceMaxOccurrences: null,
                    parentRecurringTaskId: null,
                    requireAllApprovers: true,
                    isolationMode: 'on',
                    acceptanceChecks: checks,
                    maxGateAttempts: 4,
                    extraRepos: [{ repoConnectionId: 'conn-1', mountDir: 'docs', writable: true }],
                    branchRef: 'task/t-1-9f3c1a2b',
                    branchState: 'pr-open',
                    baseSha: 'a'.repeat(40),
                    prNumber: 42,
                    prUrl: 'https://example.invalid/pr/42',
                    conflictPaths: ['src/a.ts'],
                    latestRunId: 'run-1',
                    latestRunStatus: 'completed',
                    createdAt: new Date(),
                    startedAt: null,
                    completedAt: null,
                },
            ],
            total: 1,
        });

        const tail = await svc.exportTail('u1', { includeTasks: true });
        const task = tail.tasks![0];

        expect(task.isolationMode).toBe('on');
        expect(task.acceptanceChecks).toEqual(checks);
        expect(task.maxGateAttempts).toBe(4);
        // "Also work in" repositories are user-authored configuration, so
        // they round-trip like the settings above rather than being silently
        // reset. Whether an entry may be RESTORED is decided on import, where
        // the receiving account's ownership of the connection is known.
        expect(task.extraRepos).toEqual([
            { repoConnectionId: 'conn-1', mountDir: 'docs', writable: true },
        ]);

        const serialized = JSON.stringify(task);
        for (const excluded of [
            'branchRef',
            'branchState',
            'baseSha',
            'prNumber',
            'prUrl',
            'conflictPaths',
            'latestRunId',
            'latestRunStatus',
        ]) {
            expect(serialized).not.toContain(excluded);
        }
    });

    it('serializes absent Task isolation/gate settings as explicit null (= inherit)', async () => {
        const { svc, tasks } = makeSvc();
        tasks.findByUserIdFiltered.mockResolvedValueOnce({
            rows: [
                {
                    id: 't1',
                    slug: 'T-1',
                    title: 'plain',
                    description: null,
                    status: 'todo',
                    priority: 'p3',
                    labels: null,
                    missionId: null,
                    ideaId: null,
                    workId: null,
                    parentTaskId: null,
                    isRecurring: false,
                    recurrenceRule: null,
                    recurrenceTimezone: null,
                    recurrenceEndsAt: null,
                    recurrenceMaxOccurrences: null,
                    parentRecurringTaskId: null,
                    requireAllApprovers: true,
                    createdAt: new Date(),
                    startedAt: null,
                    completedAt: null,
                },
            ],
            total: 1,
        });

        const task = (await svc.exportTail('u1', { includeTasks: true })).tasks![0];
        expect(task.isolationMode).toBeNull();
        expect(task.acceptanceChecks).toBeNull();
        expect(task.maxGateAttempts).toBeNull();
    });

    it('omits chat by default; includes it when toggle set', async () => {
        const { svc, tasks, chat } = makeSvc();
        tasks.findByUserIdFiltered.mockResolvedValue({
            rows: [
                {
                    id: 't1',
                    slug: 'T-1',
                    title: 'x',
                    description: null,
                    status: 'todo',
                    priority: 'p3',
                    labels: null,
                    missionId: null,
                    ideaId: null,
                    workId: null,
                    parentTaskId: null,
                    isRecurring: false,
                    recurrenceRule: null,
                    recurrenceTimezone: null,
                    recurrenceEndsAt: null,
                    recurrenceMaxOccurrences: null,
                    parentRecurringTaskId: null,
                    requireAllApprovers: true,
                    createdAt: new Date(),
                    startedAt: null,
                    completedAt: null,
                },
            ],
            total: 1,
        });
        chat.findNewestByTaskId.mockResolvedValue([
            {
                authorType: 'user',
                authorId: 'u1',
                body: 'hello',
                createdAt: new Date(),
            },
        ]);
        const noChat = await svc.exportTail('u1', { includeTasks: true });
        expect(noChat.tasks?.[0].chat).toBeUndefined();
        const withChat = await svc.exportTail('u1', { includeTasks: true, includeTaskChat: true });
        expect(withChat.tasks?.[0].chat).toHaveLength(1);
        expect(withChat.tasks?.[0].chatMessagesLeftOut).toBeUndefined();
        expect(chat.countByTaskId).not.toHaveBeenCalled();
    });

    it('writes the newest 500 messages of a long chat and how many older ones it left out', async () => {
        const { svc, tasks, chat } = makeSvc();
        tasks.findByUserIdFiltered.mockResolvedValue({ rows: [chattyTask()], total: 1 });
        chat.findNewestByTaskId.mockResolvedValue(messagesOfDecember(500));
        chat.countByTaskId.mockResolvedValue(742);

        const tail = await svc.exportTail('u1', { includeTasks: true, includeTaskChat: true });

        expect(chat.findNewestByTaskId).toHaveBeenCalledWith('t-long', 500);
        const exported = tail.tasks?.[0];
        expect(exported?.chat).toHaveLength(500);
        expect(exported?.chat?.[0].body).toBe('Message 1');
        expect(exported?.chat?.[499].body).toBe('Message 500');
        expect(exported?.chatMessagesLeftOut).toBe(242);
    });

    it("names each message's author as the app shows them, never by an e-mail address", async () => {
        const { svc, tasks, chat, users, agents } = makeSvc();
        tasks.findByUserIdFiltered.mockResolvedValue({ rows: [chattyTask()], total: 1 });
        const at = new Date('2026-12-02T10:00:00.000Z');
        chat.findNewestByTaskId.mockResolvedValue([
            { authorType: 'user', authorId: 'u-lena', body: 'Room booked', createdAt: at },
            { authorType: 'agent', authorId: 'a-scout', body: 'Agenda drafted', createdAt: at },
            { authorType: 'user', authorId: 'u-omar', body: 'Thanks', createdAt: at },
            { authorType: 'system', authorId: null, body: 'Status changed', createdAt: at },
            { authorType: 'user', authorId: 'u-lena', body: 'See you there', createdAt: at },
        ]);
        users.findById.mockImplementation(async (id: string) => {
            if (id === 'u-lena') return { displayName: 'Lena Hart', username: 'lena.hart' };
            if (id === 'u-omar') return { displayName: null, username: 'omar@example.com' };
            return null;
        });
        agents.findById.mockResolvedValue({ name: 'Scout' });

        const tail = await svc.exportTail('u1', { includeTasks: true, includeTaskChat: true });

        const names = tail.tasks?.[0].chat?.map((message) => message.authorName);
        expect(names).toEqual(['Lena Hart', 'Scout', undefined, undefined, 'Lena Hart']);
        expect(tail.tasks?.[0].chat?.[2]).not.toHaveProperty('authorName');
        expect(users.findById).toHaveBeenCalledTimes(2);
    });

    it('writes the names of the files of a message that was sent without a text', async () => {
        const { svc, tasks, chat } = makeSvc();
        tasks.findByUserIdFiltered.mockResolvedValue({ rows: [chattyTask()], total: 1 });
        const [sent] = messagesOfDecember(1);
        const attachments = [
            { uploadId: 'upload-1', filename: 'prices.pdf' },
            { uploadId: 'upload-2', filename: 'old page.png' },
        ];
        chat.findNewestByTaskId.mockResolvedValue([{ ...sent, body: '', attachments }]);

        const tail = await svc.exportTail('u1', { includeTasks: true, includeTaskChat: true });

        const message = tail.tasks?.[0].chat?.[0];
        expect(message?.body).toBe('prices.pdf, old page.png');
        expect(message && restoredCommentBody(message)).toBe('prices.pdf, old page.png');
    });

    it('names each part it could not read and still exports the rest', async () => {
        const { svc, tasks, chat, assignees, skills, bindings } = makeSvc();
        tasks.findByUserIdFiltered.mockResolvedValue({ rows: [chattyTask()], total: 1 });
        assignees.findByTaskId.mockRejectedValue(new Error('connection lost'));
        chat.findNewestByTaskId.mockRejectedValue(new Error('connection lost'));
        skills.findByUserIdFiltered.mockResolvedValue({
            rows: [{ id: 's1', slug: 'weekly-digest', ownerType: 'tenant', frontmatter: {} }],
            total: 1,
        });
        bindings.findBySkillId.mockRejectedValue(new Error('connection lost'));
        const unread = new ExportUnreadParts();

        const tail = await svc.exportTail(
            'u1',
            { includeSkills: true, includeTasks: true, includeTaskChat: true },
            unread,
        );

        expect(tail.tasks?.[0].slug).toBe('T-7');
        expect(tail.tasks?.[0].chat).toEqual([]);
        expect(tail.skills?.[0].bindings).toEqual([]);
        expect(unread.lines).toEqual([
            'Skill weekly-digest: exported without its bindings, which could not be read',
            'Task T-7: exported without its assignees, which could not be read',
            'Task T-7: exported without its chat messages, which could not be read',
        ]);
    });

    it('names a list it could not read and the count of older chat messages', async () => {
        const { svc, tasks, chat, agents } = makeSvc();
        agents.findByUserIdScoped.mockRejectedValue(new Error('connection lost'));
        tasks.findByUserIdFiltered.mockResolvedValue({ rows: [chattyTask()], total: 1 });
        chat.findNewestByTaskId.mockResolvedValue(messagesOfDecember(500));
        chat.countByTaskId.mockRejectedValue(new Error('connection lost'));
        const unread = new ExportUnreadParts();

        const tail = await svc.exportTail(
            'u1',
            { includeAgents: true, includeTasks: true, includeTaskChat: true },
            unread,
        );

        expect(tail.agents).toEqual([]);
        expect(tail.tasks?.[0].chat).toHaveLength(500);
        expect(unread.lines).toEqual([
            'Agents: none exported, because their list could not be read',
            'Task T-7: exported without the number of older chat messages it left out, which could not be read',
        ]);
    });

    it('gives each Task and Skill part it could not read its place in the file', async () => {
        const { svc, tasks, chat, reviewers, approvers, skills, skillFiles } = makeSvc();
        tasks.findByUserIdFiltered.mockResolvedValue({ rows: [chattyTask()], total: 1 });
        reviewers.findByTaskId.mockRejectedValue(new Error('connection lost'));
        approvers.findByTaskId.mockRejectedValue(new Error('connection lost'));
        chat.findNewestByTaskId.mockResolvedValue(messagesOfDecember(500));
        chat.countByTaskId.mockRejectedValue(new Error('connection lost'));
        skills.findByUserIdFiltered.mockResolvedValue({
            rows: [{ id: 's1', slug: 'weekly-digest', ownerType: 'tenant', frontmatter: {} }],
            total: 1,
        });
        skillFiles.findBySkillId.mockRejectedValue(new Error('connection lost'));
        const unread = new ExportUnreadParts();

        await svc.exportTail(
            'u1',
            { includeSkills: true, includeTasks: true, includeTaskChat: true },
            unread,
        );

        expect(unread.places).toEqual([
            { section: 'skills', slug: 'weekly-digest', field: 'files' },
            { section: 'tasks', slug: 'T-7', field: 'reviewers' },
            { section: 'tasks', slug: 'T-7', field: 'approvers' },
            { section: 'tasks', slug: 'T-7', field: 'chatMessagesLeftOut' },
        ]);
    });

    it('names nothing when every read works', async () => {
        const { svc, tasks } = makeSvc();
        tasks.findByUserIdFiltered.mockResolvedValue({ rows: [chattyTask()], total: 1 });
        const unread = new ExportUnreadParts();

        await svc.exportTail(
            'u1',
            { includeAgents: true, includeTasks: true, includeTaskChat: true },
            unread,
        );

        expect(unread.lines).toEqual([]);
    });

    it('writes no left-out count when a chat of exactly 500 messages fits', async () => {
        const { svc, tasks, chat } = makeSvc();
        tasks.findByUserIdFiltered.mockResolvedValue({ rows: [chattyTask()], total: 1 });
        chat.findNewestByTaskId.mockResolvedValue(messagesOfDecember(500));
        chat.countByTaskId.mockResolvedValue(500);

        const tail = await svc.exportTail('u1', { includeTasks: true, includeTaskChat: true });

        expect(tail.tasks?.[0].chat).toHaveLength(500);
        expect(tail.tasks?.[0].chatMessagesLeftOut).toBeUndefined();
    });
});

function chattyTask() {
    return {
        id: 't-long',
        slug: 'T-7',
        title: 'Plan the spring fair',
        description: null,
        status: 'in_progress',
        priority: 'p2',
        labels: null,
        missionId: null,
        ideaId: null,
        workId: null,
        parentTaskId: null,
        isRecurring: false,
        recurrenceRule: null,
        recurrenceTimezone: null,
        recurrenceEndsAt: null,
        recurrenceMaxOccurrences: null,
        parentRecurringTaskId: null,
        requireAllApprovers: true,
        createdAt: new Date('2026-11-01T08:00:00.000Z'),
        startedAt: null,
        completedAt: null,
    };
}

/** `count` messages, oldest first, as the repository gives them. */
function messagesOfDecember(count: number) {
    const start = Date.parse('2026-12-01T08:00:00.000Z');
    return Array.from({ length: count }, (_, index) => ({
        authorType: 'user',
        authorId: 'u1',
        body: `Message ${index + 1}`,
        createdAt: new Date(start + index * 60_000),
    }));
}
