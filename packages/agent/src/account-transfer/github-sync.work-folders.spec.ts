import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { ExportedWork } from './types';
import { makeFolderSync } from './__tests__/github-sync-folder.bench';

/**
 * Two Works of one account can have one short name, a personal one and one of an
 * organization. Each gets its own folder in the sync repository, and a restore brings back
 * both.
 */
describe('GitHubSyncService, two Works with one short name', () => {
    let repoDir: string;

    beforeEach(() => {
        repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-work-folders-'));
    });

    afterEach(() => {
        fs.rmSync(repoDir, { recursive: true, force: true });
    });

    function writeRepoFile(content: unknown, ...parts: string[]): void {
        const filePath = path.join(repoDir, ...parts);
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, JSON.stringify(content), 'utf-8');
    }

    function restoredOwners(works: ExportedWork[]): (string | undefined)[] {
        return works.map((work) => work.owner).sort();
    }

    it('restores the Work kept in the folder of its owner next to the one in works', async () => {
        writeRepoFile({ version: 2 }, 'manifest.json');
        writeRepoFile(
            { name: 'Garden tools', owner: 'octocat' },
            'works',
            'garden-tools',
            'config.json',
        );
        writeRepoFile(
            { name: 'Club garden tools', owner: 'garden-club' },
            'works-by-owner',
            'garden-club',
            'garden-tools',
            'config.json',
        );
        writeRepoFile(
            [{ id: 'shade', name: 'Shade' }],
            'works-by-owner',
            'garden-club',
            'garden-tools',
            'tags.json',
        );
        const { pull } = makeFolderSync(repoDir);

        const { works } = (await pull()).data;

        expect(works.map((work) => work.slug)).toEqual(['garden-tools', 'garden-tools']);
        expect(restoredOwners(works)).toEqual(['garden-club', 'octocat']);
        const club = works.find((work) => work.owner === 'garden-club');
        expect(club?.name).toBe('Club garden tools');
        expect(club?.tags).toEqual([{ id: 'shade', name: 'Shade' }]);
    });
});
