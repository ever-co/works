import { withTaskTitle } from '../task-activity-details';

describe('withTaskTitle', () => {
    it('names the Task on a row whose writer gave no title', () => {
        expect(withTaskTitle({ from: 'todo', to: 'done' }, 'Ship the release notes')).toEqual({
            from: 'todo',
            to: 'done',
            title: 'Ship the release notes',
        });
    });

    it('names the Task on a row with no details', () => {
        expect(withTaskTitle(undefined, 'Ship the release notes')).toEqual({
            title: 'Ship the release notes',
        });
    });

    it("keeps a rename's before and after", () => {
        const rename = { title: { before: 'Draft notes', after: 'Ship the release notes' } };

        expect(withTaskTitle(rename, 'Ship the release notes')).toEqual(rename);
    });

    it('keeps the title the writer gave', () => {
        expect(
            withTaskTitle({ slug: 'T-12', title: 'Draft notes' }, 'Ship the release notes'),
        ).toEqual({
            slug: 'T-12',
            title: 'Draft notes',
        });
    });

    it('adds nothing for a blank title', () => {
        expect(withTaskTitle({ slug: 'T-12' }, '  ')).toEqual({ slug: 'T-12' });
    });

    it('adds nothing for a Task read without its title', () => {
        expect(withTaskTitle({ from: 'todo', to: 'done' }, undefined)).toEqual({
            from: 'todo',
            to: 'done',
        });
        expect(withTaskTitle({ slug: 'T-12' }, null)).toEqual({ slug: 'T-12' });
    });

    it('leaves the details it was given untouched', () => {
        const details = { slug: 'T-12' };

        withTaskTitle(details, 'Ship the release notes');

        expect(details).toEqual({ slug: 'T-12' });
    });
});
