import { syncWorkFolders } from '../sync-work-folders';

describe('syncWorkFolders', () => {
    const personal = { slug: 'garden-tools', owner: 'octocat' };
    const club = { slug: 'garden-tools', owner: 'garden-club' };
    const recipes = { slug: 'recipes', owner: 'octocat' };
    const noEarlierFolder = () => null;

    it('gives a Work whose short name no other Work has the folder of its name', () => {
        expect(syncWorkFolders([recipes], () => 'someone-else')).toEqual([['works', 'recipes']]);
    });

    it('leaves the folder of the name to the Work the earlier sync wrote there', () => {
        const folders = syncWorkFolders([club, personal], () => 'Octocat');

        expect(folders).toEqual([
            ['works-by-owner', 'garden-club', 'garden-tools'],
            ['works', 'garden-tools'],
        ]);
    });

    it('chooses by owner and not by the order of the export when no earlier sync decides', () => {
        const oneOrder = syncWorkFolders([personal, club], noEarlierFolder);
        const otherOrder = syncWorkFolders([club, personal], noEarlierFolder);

        expect(oneOrder).toEqual([
            ['works-by-owner', 'octocat', 'garden-tools'],
            ['works', 'garden-tools'],
        ]);
        expect(otherOrder).toEqual([
            ['works', 'garden-tools'],
            ['works-by-owner', 'octocat', 'garden-tools'],
        ]);
    });

    it('chooses the same Work on a server whose language orders text another way', () => {
        const reversed = jest.spyOn(String.prototype, 'localeCompare').mockImplementation(function (
            this: string,
            other: string,
        ) {
            if (this < other) {
                return 1;
            }
            if (this > other) {
                return -1;
            }
            return 0;
        });

        try {
            expect(syncWorkFolders([personal, club], noEarlierFolder)).toEqual([
                ['works-by-owner', 'octocat', 'garden-tools'],
                ['works', 'garden-tools'],
            ]);
        } finally {
            reversed.mockRestore();
        }
    });

    it('chooses by owner when the Work of the earlier folder moved to another owner', () => {
        const moved = { slug: 'garden-tools', owner: 'allotments' };

        const folders = syncWorkFolders([personal, moved], () => 'garden-club');

        expect(folders).toEqual([
            ['works-by-owner', 'octocat', 'garden-tools'],
            ['works', 'garden-tools'],
        ]);
    });

    it('gives a Work without an owner a folder no Git login can have', () => {
        const ownerless = { slug: 'garden-tools' };

        expect(syncWorkFolders([ownerless, club], () => 'garden-club')).toEqual([
            ['works-by-owner', '_', 'garden-tools'],
            ['works', 'garden-tools'],
        ]);
    });
});
