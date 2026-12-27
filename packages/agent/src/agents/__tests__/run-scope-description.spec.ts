import {
    RUN_SCOPE_DESCRIPTION_MAX_CHARS,
    RunScopeDescriptionService,
} from '../run-scope-description.service';

const AGENT = {
    userId: 'user-1',
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    missionId: null,
    ideaId: null,
    workId: null,
};
const OWN = { userId: 'user-1', tenantId: 'tenant-1', organizationId: 'org-1' };

describe('RunScopeDescriptionService', () => {
    let missions: { findOne: jest.Mock };
    let ideas: { findOne: jest.Mock };
    let works: { findOne: jest.Mock };
    let service: RunScopeDescriptionService;

    beforeEach(() => {
        missions = {
            findOne: jest.fn().mockResolvedValue({
                title: 'Open a second bakery',
                description: 'In Porto, before the summer.',
            }),
        };
        ideas = {
            findOne: jest.fn().mockResolvedValue({
                title: 'Bread by bicycle',
                description: 'Deliver to the streets around the shop.',
            }),
        };
        works = {
            findOne: jest.fn().mockResolvedValue({
                name: 'Bakery website',
                description: 'Shows the bread of the day.\nTakes orders until 18:00.',
            }),
        };
        service = new RunScopeDescriptionService(missions as any, ideas as any, works as any);
    });

    it.each([
        ['missionId', 'Mission "Open a second bakery":\nIn Porto, before the summer.'],
        ['ideaId', 'Idea "Bread by bicycle":\nDeliver to the streets around the shop.'],
        [
            'workId',
            'Work "Bakery website":\nShows the bread of the day.\nTakes orders until 18:00.',
        ],
    ])('says what the Agent with a %s works on', async (pointer, expected) => {
        expect(await service.describe({ ...AGENT, [pointer]: 'row-1' })).toBe(expected);
    });

    it('reads only what belongs to the person and the Organization of the Agent', async () => {
        await service.describe({ ...AGENT, workId: 'work-1' });

        expect(works.findOne).toHaveBeenCalledWith({ where: [{ id: 'work-1', ...OWN }] });
    });

    it('takes the scope of the Task when the Task has one', async () => {
        const agent = { ...AGENT, workId: 'work-of-the-agent' };
        const text = await service.describe(agent, { missionId: 'mission-1', workId: 'work-2' });

        expect(text).toContain('Mission "Open a second bakery"');
        expect(text).toContain('Work "Bakery website"');
        expect(works.findOne.mock.calls[0][0].where[0].id).toBe('work-2');
    });

    it('keeps the scope of the Agent for a Task without one', async () => {
        await service.describe({ ...AGENT, workId: 'work-1' }, { workId: null });

        expect(works.findOne.mock.calls[0][0].where[0].id).toBe('work-1');
    });

    it('says nothing for an Agent of the whole workspace', async () => {
        expect(await service.describe(AGENT)).toBeNull();
        expect(works.findOne).not.toHaveBeenCalled();
    });

    it('cuts a long description and says how much is missing', async () => {
        works.findOne.mockResolvedValue({
            name: 'Bakery website',
            description: 'x'.repeat(RUN_SCOPE_DESCRIPTION_MAX_CHARS + 50),
        });

        const text = await service.describe({ ...AGENT, workId: 'work-1' });

        expect(text).toContain('Work "Bakery website"');
        expect(text).toContain('50 more characters were left out.');
        expect(text.match(/x{10,}/)[0]).toHaveLength(RUN_SCOPE_DESCRIPTION_MAX_CHARS);
    });

    it('leaves out what is gone or cannot be read', async () => {
        missions.findOne.mockResolvedValue(null);
        works.findOne.mockRejectedValue(new Error('database gone'));
        const agent = { ...AGENT, missionId: 'mission-1', workId: 'work-1' };

        expect(await service.describe(agent)).toBeNull();
    });

    it('names a Work that has no description yet', async () => {
        works.findOne.mockResolvedValue({ name: 'Bakery "new"\nwebsite', description: '' });

        expect(await service.describe({ ...AGENT, workId: 'work-1' })).toBe(
            'Work "Bakery "new" website", without a description.',
        );
    });
});
