import { isOutsideOwnWork } from '../own-work-run';

describe('isOutsideOwnWork', () => {
    const own = { workId: 'work-1', userId: 'person-1' };

    it.each([
        ['a run without a Task', own, false],
        ['a Task of its Work', { ...own, taskId: 'task-1', taskWorkIds: ['work-1'] }, false],
        ['any Task of an Agent without a Work', { ...own, workId: null, taskId: 'task-1' }, false],
        ['a Task of another Work', { ...own, taskId: 'task-1', taskWorkIds: ['work-2'] }, true],
        [
            'help for a Task without a Work',
            { ...own, taskId: 't', taskWorkIds: ['work-1', null] },
            true,
        ],
        ['a Task whose Work is unknown', { ...own, taskId: 'task-1' }, true],
        ['an App Work', { ...own, isAppWorkRun: true }, true],
    ])('%s', (_name, run, expected) => {
        expect(isOutsideOwnWork(run)).toBe(expected);
    });
});
