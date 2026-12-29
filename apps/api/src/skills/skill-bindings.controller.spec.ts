import { SkillBindingsController } from './skill-bindings.controller';
import type { AuthenticatedUser } from '../auth/types/auth.types';

const AUTH = { userId: 'u1' } as AuthenticatedUser;

function makeBinding(over: object = {}) {
    return {
        id: 'b1',
        skillId: 'sk1',
        userId: 'u1',
        targetType: 'work',
        targetId: 'w1',
        priority: 100,
        injectIntoAgent: true,
        injectIntoGenerator: true,
        skill: {
            id: 'sk1',
            slug: 'house-style',
            title: 'House style',
            description: 'How we write',
            version: '1.0.0',
            instructionsMd: 'Short sentences.',
            readiness: 'ready',
            disabledAt: null,
        },
        ...over,
    };
}

describe('SkillBindingsController.listForTarget', () => {
    it('answers the Skills of the Work and of the account without their text', async () => {
        const service = {
            listTargetBindings: jest.fn().mockResolvedValue({
                attached: [makeBinding()],
                inherited: [
                    makeBinding({
                        id: 'b2',
                        targetType: 'tenant',
                        targetId: null,
                        injectIntoGenerator: false,
                    }),
                ],
            }),
        };
        const controller = new SkillBindingsController(service as never);

        const answer = await controller.listForTarget(AUTH, { targetType: 'work', targetId: 'w1' });

        expect(service.listTargetBindings).toHaveBeenCalledWith('u1', 'work', 'w1');
        expect(answer.data).toEqual([
            {
                id: 'b1',
                skillId: 'sk1',
                targetType: 'work',
                targetId: 'w1',
                priority: 100,
                injectIntoAgent: true,
                injectIntoGenerator: true,
                skill: {
                    id: 'sk1',
                    slug: 'house-style',
                    title: 'House style',
                    description: 'How we write',
                    version: '1.0.0',
                    cardState: 'ready',
                },
            },
        ]);
        expect(answer.inherited).toEqual([
            expect.objectContaining({ id: 'b2', targetId: null, injectIntoGenerator: false }),
        ]);
    });
});

describe('SkillBindingsController.update', () => {
    it('reads an empty value as left out, like an absent one', async () => {
        const service = { updateBinding: jest.fn().mockResolvedValue(makeBinding()) };
        const controller = new SkillBindingsController(service as never);
        const body = JSON.parse('{"priority":null,"injectIntoGenerator":false}');

        await controller.update(AUTH, 'b1', body);

        expect(service.updateBinding).toHaveBeenCalledWith('u1', 'b1', {
            priority: undefined,
            injectIntoAgent: undefined,
            injectIntoGenerator: false,
        });
    });
});
