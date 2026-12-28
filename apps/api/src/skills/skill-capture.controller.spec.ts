import 'reflect-metadata';
import { NotFoundException, ValidationPipe } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { CaptureSkillFromRunDto } from './dto/skill.dto';
import { SkillCaptureController } from './skill-capture.controller';

const AUTH = { userId: 'u1' } as AuthenticatedUser;
const RUN = '11111111-1111-4111-8111-111111111111';
const SKILL = '22222222-2222-4222-8222-222222222222';
const WORK = '33333333-3333-4333-8333-333333333333';
const SCOPE = { tenantId: 't1', organizationId: 'o1' };
const DRAFTING = {
    runId: RUN,
    state: 'drafting',
    skillId: SKILL,
    title: 'Skill from a run',
    lastOutcome: null,
};

function build() {
    const capture = {
        start: jest.fn(async () => DRAFTING),
        statusOf: jest.fn(async () => DRAFTING),
        accept: jest.fn(async () => ({ id: SKILL, reviewState: null })),
    };
    const controller = new SkillCaptureController(
        capture as never,
        { getScope: () => SCOPE } as never,
    );
    return { controller, capture };
}

async function read(body: Record<string, unknown>): Promise<CaptureSkillFromRunDto> {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    return pipe.transform(body, { type: 'body', metatype: CaptureSkillFromRunDto });
}

describe('SkillCaptureController', () => {
    it('drafts a Skill for the person and the workspace of the request', async () => {
        const { controller, capture } = build();
        const body = await read({ runId: RUN, title: 'Refunds', emphasis: 'the 14 days' });

        await expect(controller.start(AUTH, body)).resolves.toEqual(DRAFTING);

        expect(capture.start).toHaveBeenCalledWith(
            'u1',
            expect.objectContaining({ runId: RUN, title: 'Refunds', emphasis: 'the 14 days' }),
            SCOPE,
        );
    });

    it('takes a run alone, and asks which Work when the Skill is for a Work', async () => {
        await expect(read({ runId: RUN })).resolves.toMatchObject({ runId: RUN });
        await expect(read({ runId: RUN, ownerType: 'tenant' })).resolves.toBeDefined();
        await expect(read({ runId: RUN, ownerType: 'work' })).rejects.toThrow();
        await expect(read({ runId: RUN, ownerType: 'work', ownerId: WORK })).resolves.toBeDefined();
        await expect(read({ runId: 'not-a-run' })).rejects.toThrow();
        await expect(read({ runId: RUN, title: 'x'.repeat(121) })).rejects.toThrow();
        await expect(read({ runId: RUN, emphasis: 'x'.repeat(281) })).rejects.toThrow();
    });

    it('answers not found for a run or a Skill of somebody else', async () => {
        const { controller, capture } = build();
        capture.statusOf.mockRejectedValue(new NotFoundException());
        capture.accept.mockRejectedValue(new NotFoundException());

        await expect(controller.status(AUTH, RUN)).rejects.toThrow(NotFoundException);
        await expect(controller.accept(AUTH, SKILL)).rejects.toThrow(NotFoundException);
        expect(capture.accept).toHaveBeenCalledWith('u1', SKILL, SCOPE);
    });

    it('limits how often a person asks: ten drafts an hour', () => {
        const limits = Reflect.getMetadataKeys(SkillCaptureController.prototype.start)
            .filter((key) => String(key).startsWith('THROTTLER:'))
            .map((key) => Reflect.getMetadata(key, SkillCaptureController.prototype.start));
        expect(limits).toEqual(expect.arrayContaining([10, 3_600_000]));
    });
});
