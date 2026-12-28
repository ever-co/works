import type { Task } from '../../entities/task.entity';
import { TaskWorkspaceService } from '../task-workspace.service';

/** A run that stopped before it was done: its work outlives the cloud workspace, and nothing more. */
describe('TaskWorkspaceService.keepUnfinishedRun', () => {
    const workspace = {
        cwd: '/ws/task',
        branch: 'task/t-42',
        baseSha: 'abc123def456',
        reused: false,
        provider: 'workspace',
    };
    const task = { id: 'task-1', slug: 't-42', workId: 'work-1', userId: 'user-1' } as Task;
    const withPullRequest = {
        ...task,
        branchState: 'pr-open',
        prState: 'open',
        prNumber: 7,
        prUrl: 'https://example.com/pull/7',
    } as Task;

    let tasks: { updateById: jest.Mock; findById: jest.Mock };
    let workspaceFacade: Record<string, jest.Mock>;
    let gitFacade: { getRepository: jest.Mock; createPullRequest: jest.Mock };
    let transitions: { transition: jest.Mock };
    let mergePolicy: { resolve: jest.Mock };

    beforeEach(() => {
        tasks = { updateById: jest.fn(), findById: jest.fn() };
        workspaceFacade = {
            finalize: jest
                .fn()
                .mockResolvedValue({ pushed: true, headSha: 'cafe42', empty: false }),
            simulateMerge: jest.fn(),
            branchChanges: jest.fn().mockResolvedValue({ paths: ['src/x.ts'], contents: {} }),
            supportsJudgedPublish: jest.fn().mockResolvedValue(true),
        };
        gitFacade = {
            getRepository: jest.fn().mockResolvedValue({ defaultBranch: 'main' }),
            createPullRequest: jest.fn(),
        };
        transitions = { transition: jest.fn() };
        mergePolicy = { resolve: jest.fn() };
    });

    function keep(of: Task) {
        const work = {
            id: 'work-1',
            gitProvider: 'github',
            getRepoOwner: () => 'acme',
            getDataRepo: () => 'site-data',
        };
        const service = new TaskWorkspaceService(
            { findById: jest.fn().mockResolvedValue(work) } as never,
            tasks as never,
            { setWorkspaceMeta: jest.fn() } as never,
            workspaceFacade as never,
            gitFacade as never,
            transitions as never,
            { post: jest.fn() } as never,
            mergePolicy as never,
            { log: jest.fn() } as never,
        );
        return service.keepUnfinishedRun({
            task: of,
            userId: 'user-1',
            agentId: 'agent-1',
            workspace,
        });
    }

    it('pushes the work to the branch, without a pull request or a review', async () => {
        await expect(keep(task)).resolves.toBe('saved');

        expect(workspaceFacade.finalize).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({ push: true }),
            expect.anything(),
        );
        expect(tasks.updateById).toHaveBeenCalledWith('task-1', { branchState: 'pushed' });
        expect(gitFacade.createPullRequest).not.toHaveBeenCalled();
        expect(transitions.transition).not.toHaveBeenCalled();
    });

    it('says when there was nothing to save', async () => {
        workspaceFacade.finalize.mockResolvedValue({ pushed: false, empty: true });
        await expect(keep(task)).resolves.toBe('no-changes');
    });

    it('stays off an open pull request that agents may merge on green checks', async () => {
        mergePolicy.resolve.mockResolvedValue({ policy: { allowAgentMerge: true } });

        await expect(keep(withPullRequest)).resolves.toBe('not-saved');
        expect(workspaceFacade.finalize).not.toHaveBeenCalled();
    });

    it('joins an open pull request that a person merges', async () => {
        mergePolicy.resolve.mockResolvedValue({ policy: { allowAgentMerge: false } });

        await expect(keep(withPullRequest)).resolves.toBe('saved');
        expect(tasks.updateById).not.toHaveBeenCalledWith('task-1', { branchState: 'pushed' });
    });
});
