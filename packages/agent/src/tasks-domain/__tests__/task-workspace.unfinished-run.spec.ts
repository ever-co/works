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
    let gitFacade: Record<string, jest.Mock>;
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
            getCommitShaForRef: jest.fn().mockResolvedValue('beef01'),
        };
        transitions = { transition: jest.fn() };
        mergePolicy = { resolve: jest.fn() };
    });

    function keep(of: Task, reused = false) {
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
            workspace: { ...workspace, reused },
        });
    }

    const expectNothingPushed = () => {
        expect(workspaceFacade.finalize).not.toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ push: true }),
            expect.anything(),
        );
    };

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

    describe("a run that went on from an earlier run's branch", () => {
        it('has nothing to save when it changed nothing', async () => {
            gitFacade.getCommitShaForRef.mockResolvedValue('cafe42');

            await expect(keep(task, true)).resolves.toBe('no-changes');

            expect(gitFacade.getCommitShaForRef).toHaveBeenCalledWith(
                'acme',
                'site-data',
                'heads/task/t-42',
                expect.anything(),
            );
            expectNothingPushed();
        });

        it('does not report lost changes where the merge policy keeps it off the pull request', async () => {
            mergePolicy.resolve.mockResolvedValue({ policy: { allowAgentMerge: true } });
            gitFacade.getCommitShaForRef.mockResolvedValue('cafe42');

            await expect(keep(withPullRequest, true)).resolves.toBe('no-changes');
        });

        it('is saved when it changed something, or when the branch cannot be read', async () => {
            await expect(keep(task, true)).resolves.toBe('saved');

            gitFacade.getCommitShaForRef.mockRejectedValue(new Error('rate limited'));
            await expect(keep(task, true)).resolves.toBe('saved');
        });
    });

    it('does not bring back a branch that was discarded while the run was ending', async () => {
        tasks.findById.mockResolvedValue({ ...task, branchRef: null, branchState: 'discarded' });

        await expect(keep(task, true)).resolves.toBe('not-saved');

        expect(workspaceFacade.finalize).not.toHaveBeenCalled();
        expect(tasks.updateById).not.toHaveBeenCalled();
    });
});
