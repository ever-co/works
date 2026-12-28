import type { Repository } from 'typeorm';
import {
    TaskApproverRepository,
    TaskAssigneeRepository,
    TaskReviewerRepository,
} from '../task-side.repositories';

const find = jest.fn().mockResolvedValue([]);
const repo = { find } as unknown as Repository<never>;

describe('the people of a Task', () => {
    it.each([
        ['assignees', new TaskAssigneeRepository(repo)],
        ['reviewers', new TaskReviewerRepository(repo)],
        ['approvers', new TaskApproverRepository(repo)],
    ])('reads the %s in the order they were added', async (_role, people) => {
        await people.findByTaskId('t-1');

        expect(find).toHaveBeenLastCalledWith({
            where: { taskId: 't-1' },
            order: { createdAt: 'ASC', id: 'ASC' },
        });
    });
});
