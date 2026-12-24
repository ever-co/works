import { ExportUnreadParts } from './export-unread-parts';

describe('ExportUnreadParts', () => {
    it('gives the value read and names nothing when the read works', async () => {
        const unread = new ExportUnreadParts();

        const rows = await unread.readOr(Promise.resolve(['a']), [], 'Task T-5', 'its assignees');

        expect(rows).toEqual(['a']);
        expect(unread.lines).toEqual([]);
    });

    it('gives the fallback and names the part when the read fails', async () => {
        const unread = new ExportUnreadParts();

        const rows = await unread.readOr(
            Promise.reject(new Error('connection lost')),
            [],
            'Task T-5',
            'its chat messages',
        );

        expect(rows).toEqual([]);
        expect(unread.lines).toEqual([
            'Task T-5: exported without its chat messages, which could not be read',
        ]);
    });

    it('names a part left out whole and a list that could not be read, in order', () => {
        const unread = new ExportUnreadParts();

        unread.notExported('Agent Scout');
        unread.noneExported('Tasks');

        expect(unread.lines).toEqual([
            'Agent Scout: not exported, because it could not be read',
            'Tasks: none exported, because their list could not be read',
        ]);
    });

    it('keeps the place of a part that could not be read, and none for a read that worked', async () => {
        const unread = new ExportUnreadParts();

        await unread.readOr(Promise.resolve(['a']), [], 'Task T-4', 'its assignees', {
            section: 'tasks',
            slug: 'T-4',
            field: 'assignees',
        });
        await unread.readOr(
            Promise.reject(new Error('lost')),
            [],
            'Task T-5',
            'its chat messages',
            {
                section: 'tasks',
                slug: 'T-5',
                field: 'chat',
            },
        );
        unread.exportedWithout('Work garden', 'the text of its comparison a-vs-b', {
            section: 'comparisons',
            workSlug: 'garden',
            slug: 'a-vs-b',
        });
        unread.notExported('Agent Scout');

        expect(unread.places).toEqual([
            { section: 'tasks', slug: 'T-5', field: 'chat' },
            { section: 'comparisons', workSlug: 'garden', slug: 'a-vs-b' },
        ]);
        expect(unread.lines).toHaveLength(3);
    });

    it('keeps the reason of a failure out of the line', async () => {
        const unread = new ExportUnreadParts();

        await unread.readOr(
            Promise.reject(new Error('database at 10.0.0.7 refused the connection')),
            null,
            'Work garden',
            'its items',
        );

        expect(unread.lines.join(' ')).not.toContain('10.0.0.7');
    });
});
