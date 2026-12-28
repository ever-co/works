import type { Skill } from '@ever-works/agent/skills';
import { SkillCatalogUpdatesService } from './skill-catalog-updates.service';

function makeSkill(over: Partial<Skill> = {}): Skill {
    return {
        id: 'sk1',
        sourceCatalogSlug: 'git',
        sourceCatalogVersion: '1.0.0',
        sourcePath: 'everworks-skills',
        version: '1.0.0',
        ...over,
    } as Skill;
}

function makeService(catalogVersion: string, providerId = 'everworks-skills') {
    const facade = {
        checkForUpdates: jest.fn(async (installed: Record<string, string>) => {
            const isListed = installed.git !== undefined && installed.git !== catalogVersion;
            const update = { slug: 'git', oldVersion: installed.git, newVersion: catalogVersion };
            return { updated: isListed ? [update] : [] };
        }),
        getEntry: jest.fn(async () => ({
            entry: { slug: 'git', version: catalogVersion },
            providerId,
        })),
    };
    return { service: new SkillCatalogUpdatesService(facade as never), facade };
}

describe('SkillCatalogUpdatesService.findNewerVersions', () => {
    it('names the newer version of each Skill that is behind, and only of those', async () => {
        const { service } = makeService('1.1.0');
        const behind = makeSkill();
        const current = makeSkill({ id: 'sk2', sourceCatalogVersion: '1.1.0' });
        const written = makeSkill({ id: 'sk3', sourceCatalogSlug: null });

        const newer = await service.findNewerVersions('u1', [current, behind, written]);

        expect([...newer]).toEqual([['sk1', '1.1.0']]);
    });

    it('does not ask the catalog when no Skill came from one', async () => {
        const { service, facade } = makeService('1.1.0');

        await service.findNewerVersions('u1', [makeSkill({ sourceCatalogSlug: null })]);

        expect(facade.checkForUpdates).not.toHaveBeenCalled();
    });

    it('offers neither an older version nor the Skill of another catalog', async () => {
        const older = makeService('0.9.0').service;
        const otherCatalog = makeService('2.0.0', 'other-skills').service;

        expect(await older.findNewerVersions('u1', [makeSkill()])).toEqual(new Map());
        expect(await otherCatalog.findNewerVersions('u1', [makeSkill()])).toEqual(new Map());
    });

    it('answers without updates when the catalog fails or takes too long', async () => {
        jest.useFakeTimers();
        const { service, facade } = makeService('1.1.0');
        jest.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);

        facade.checkForUpdates.mockRejectedValueOnce(new Error('offline'));
        expect(await service.findNewerVersions('u1', [makeSkill()])).toEqual(new Map());

        facade.checkForUpdates.mockReturnValueOnce(new Promise(() => undefined));
        const answer = service.findNewerVersions('u1', [makeSkill()]);
        await jest.advanceTimersByTimeAsync(1500);
        expect(await answer).toEqual(new Map());
        jest.useRealTimers();
    });
});
