import { AgentsSkillsTasksImportService } from './agents-skills-tasks-import.service';
import type { AccountExportV2Tail, ExportedTask } from './agents-skills-tasks-types';

/** An import that gives back what a Task of the file carried. */
describe('AgentsSkillsTasksImportService — restoring Tasks', () => {
    function makeSvc() {
        const agentExport = { importOne: jest.fn() };
        const skillsService = { create: jest.fn() };
        let created = 0;
        const tasksService = {
            create: jest.fn(async (_userId: string, input: { title: string }) => {
                created += 1;
                return { id: `t-new-${created}`, slug: `T-${created}`, title: input.title };
            }),
        };
        const svc = new AgentsSkillsTasksImportService(
            agentExport as any,
            skillsService as any,
            tasksService as any,
        );
        return { svc, tasksService };
    }

    function makeTask(overrides: Partial<ExportedTask> = {}): ExportedTask {
        return {
            __kind: 'task',
            slug: 'T-1',
            title: 'Plan the reading list',
            description: null,
            status: 'backlog',
            priority: 'p3',
            labels: null,
            missionSourceId: null,
            ideaSourceId: null,
            workSourceId: null,
            parentTaskSlug: null,
            isRecurring: false,
            recurrenceRule: null,
            recurrenceTimezone: null,
            recurrenceEndsAt: null,
            recurrenceMaxOccurrences: null,
            parentRecurringTaskSlug: null,
            assignees: [],
            reviewers: [],
            approvers: [],
            requireAllApprovers: true,
            createdAt: '2026-07-01T00:00:00.000Z',
            ...overrides,
        };
    }

    function tailOf(tasks: ExportedTask[]): AccountExportV2Tail {
        return { tasks } as AccountExportV2Tail;
    }

    it('creates the Tasks in the order of their old numbers', async () => {
        const { svc, tasksService } = makeSvc();

        await svc.importTail(
            'u1',
            tailOf([
                makeTask({ slug: 'T-12', title: 'Twelve' }),
                makeTask({ slug: 'T-3', title: 'Three' }),
                makeTask({ slug: 'T-7', title: 'Seven' }),
            ]),
            { importTasks: true },
        );

        const titles = tasksService.create.mock.calls.map((call) => call[1].title);
        expect(titles).toEqual(['Three', 'Seven', 'Twelve']);
    });
});
