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
        listVersions: jest.fn(
            async (_scope: { userId: string }) =>
                new Map([['git', { version: catalogVersion, providerId }]]),
        ),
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

        expect(facade.listVersions).not.toHaveBeenCalled();
    });

    it('reads the catalog once for all Skills of a person, and again after some minutes', async () => {
        jest.useFakeTimers();
        const { service, facade } = makeService('1.1.0');
        const skills = [makeSkill(), makeSkill({ id: 'sk2' }), makeSkill({ id: 'sk3' })];

        expect((await service.findNewerVersions('u1', skills)).size).toBe(3);
        expect((await service.findNewerVersions('u1', skills)).size).toBe(3);
        expect(facade.listVersions).toHaveBeenCalledTimes(1);
        expect(facade.getEntry).not.toHaveBeenCalled();

        await service.findNewerVersions('u2', skills);
        expect(facade.listVersions).toHaveBeenLastCalledWith({ userId: 'u2' });

        jest.setSystemTime(Date.now() + 5 * 60_000);
        await service.findNewerVersions('u1', skills);
        expect(facade.listVersions).toHaveBeenCalledTimes(3);
        jest.useRealTimers();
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

        facade.listVersions.mockRejectedValueOnce(new Error('offline'));
        expect(await service.findNewerVersions('u1', [makeSkill()])).toEqual(new Map());

        const slowCatalog = new Map([
            ['git', { version: '1.1.0', providerId: 'everworks-skills' }],
        ]);
        facade.listVersions.mockReturnValueOnce(
            new Promise((resolve) => setTimeout(() => resolve(slowCatalog), 4000)),
        );
        const answer = service.findNewerVersions('u1', [makeSkill()]);
        await jest.advanceTimersByTimeAsync(1500);
        expect(await answer).toEqual(new Map());

        await jest.advanceTimersByTimeAsync(2500);
        const nextLoad = await service.findNewerVersions('u1', [makeSkill()]);
        expect([...nextLoad]).toEqual([['sk1', '1.1.0']]);
        expect(facade.listVersions).toHaveBeenCalledTimes(2);
        jest.useRealTimers();
    });
});
