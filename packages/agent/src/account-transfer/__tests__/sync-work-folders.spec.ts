import {
    safeFolderName,
    syncWorkFolders,
    textOfSafeFolderName,
    workFolderSeeds,
} from '../sync-work-folders';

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

    it('keeps the folder of the name for the Work of the earlier folder that moved to another owner', () => {
        const moved = { slug: 'garden-tools', owner: 'zinnia' };
        const hasOwnFolder = (segments: readonly string[]) => segments[1] === 'octocat';

        const folders = syncWorkFolders([personal, moved], () => 'garden-club', hasOwnFolder);

        expect(folders).toEqual([
            ['works-by-owner', 'octocat', 'garden-tools'],
            ['works', 'garden-tools'],
        ]);
    });
});

describe('workFolderSeeds', () => {
    const anna = { slug: 'garden-tools', owner: 'anna' };
    const zoe = { slug: 'garden-tools', owner: 'zoe' };
    const zoeFolder = ['works-by-owner', 'zoe', 'garden-tools'];
    const hasZoeFolder = (segments: readonly string[]) => segments[1] === 'zoe';

    it('leaves alone a Work that stays in its folder', () => {
        const folders = syncWorkFolders([anna, zoe], () => 'anna', hasZoeFolder);

        expect(workFolderSeeds([anna, zoe], folders, () => 'anna', hasZoeFolder)).toEqual([
            null,
            null,
        ]);
    });

    it('gives a Work that takes over the folder of the name its own files', () => {
        const folders = syncWorkFolders([zoe], () => 'anna', hasZoeFolder);

        expect(folders).toEqual([['works', 'garden-tools']]);
        expect(workFolderSeeds([zoe], folders, () => 'anna', hasZoeFolder)).toEqual([
            { from: zoeFolder },
        ]);
    });

    it('empties the folder of the name for a new Work when it holds another Work', () => {
        const newWork = { slug: 'garden-tools', owner: 'aaron' };
        const folders = [
            ['works', 'garden-tools'],
            ['works-by-owner', 'anna', 'garden-tools'],
        ];

        expect(
            workFolderSeeds(
                [newWork, anna],
                folders,
                () => 'anna',
                () => false,
            ),
        ).toEqual([{ from: null }, { from: ['works', 'garden-tools'] }]);
    });

    it('takes nothing for a single Work whatever its owner, as before', () => {
        const folders = syncWorkFolders([zoe], () => 'anna');

        expect(
            workFolderSeeds(
                [zoe],
                folders,
                () => 'anna',
                () => false,
            ),
        ).toEqual([null]);
    });
});

describe('safeFolderName', () => {
    it('keeps an owner of small letters, digits and dashes as it is', () => {
        expect(safeFolderName('garden-club-2')).toBe('garden-club-2');
    });

    it('gives each owner its own folder, also on a disk that does not tell capitals apart', () => {
        const names = ['nadia.k', 'nadia k', 'Nadia.K', 'nadia_k', 'nadia-k', 'Nadia-K'].map(
            safeFolderName,
        );

        expect(names).toEqual([
            'nadia__2e_k',
            'nadia__20_k',
            '_nadia__2e__k',
            'nadia__5f_k',
            'nadia-k',
            '_nadia-_k',
        ]);
        expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
        for (const name of names) {
            expect(name).toMatch(/^[a-z0-9_-]+$/);
        }
    });

    it('answers a short digest of the same form for a very long owner', () => {
        const long = 'Ä'.repeat(60);

        expect(safeFolderName(long)).toMatch(/^__-[0-9a-f]{64}$/);
        expect(safeFolderName(long)).toBe(safeFolderName(long));
        expect(safeFolderName(long)).not.toBe(safeFolderName(`${long}b`));
    });
});

describe('syncWorkFolders, owners written with other capitals', () => {
    const lower = { slug: 'garden-tools', owner: 'nadia.k' };
    const capitals = { slug: 'garden-tools', owner: 'Nadia.K' };

    it('chooses the same Work whatever the order of the export', () => {
        const noEarlierFolder = () => null;

        expect(syncWorkFolders([lower, capitals], noEarlierFolder)).toEqual([
            ['works-by-owner', 'nadia__2e_k', 'garden-tools'],
            ['works', 'garden-tools'],
        ]);
        expect(syncWorkFolders([capitals, lower], noEarlierFolder)).toEqual([
            ['works', 'garden-tools'],
            ['works-by-owner', 'nadia__2e_k', 'garden-tools'],
        ]);
    });

    it('leaves the folder of the name to the owner written as the earlier sync wrote it', () => {
        expect(syncWorkFolders([capitals, lower], () => 'nadia.k')).toEqual([
            ['works-by-owner', '_nadia__2e__k', 'garden-tools'],
            ['works', 'garden-tools'],
        ]);
    });
});

describe('textOfSafeFolderName', () => {
    it.each(['garden-tools', 'Recipes', 'nadia.k', 'nadia k', 'my_org', 'Ä-ü', '😀'])(
        'reads back %s',
        (text) => {
            expect(textOfSafeFolderName(safeFolderName(text))).toBe(text);
        },
    );

    it.each(['Recipes', '_', '_1', '__2e', '__zz_', '__110000_', '__61_', `__-${'a'.repeat(64)}`])(
        'reads no text from %s, a name the sync never writes',
        (name) => {
            expect(textOfSafeFolderName(name)).toBeNull();
        },
    );
});

describe('syncWorkFolders, short names that differ only in capitals', () => {
    const small = { slug: 'recipes', owner: 'nadia' };
    const capital = { slug: 'Recipes', owner: 'nadia' };
    const club = { slug: 'recipes', owner: 'garden-club' };

    it('never gives two of them one folder, whatever the order of the export', () => {
        const oneOrder = syncWorkFolders([small, capital, club], () => null);
        const otherOrder = syncWorkFolders([club, capital, small], () => null);

        expect(oneOrder).toEqual([
            ['works-by-owner', 'nadia', 'recipes'],
            ['works-by-owner', 'nadia', '_recipes'],
            ['works', 'recipes'],
        ]);
        expect(otherOrder).toEqual([oneOrder[2], oneOrder[1], oneOrder[0]]);
        const folders = oneOrder.map((segments) => segments.join('/').toLowerCase());
        expect(new Set(folders).size).toBe(3);
    });
});
