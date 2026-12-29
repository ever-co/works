import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import type { SkillOpenRepair } from '@ever-works/contracts';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { RepairSkillDto } from './dto/skill-repair.dto';
import { SkillRepairController } from './skill-repair.controller';
import { SkillsController } from './skills.controller';

const AUTH = { userId: 'u1' } as AuthenticatedUser;
const SKILL = '11111111-1111-4111-8111-111111111111';
const AGENT = '22222222-2222-4222-8222-222222222222';
const SCOPE = { tenantId: 't1', organizationId: 'o1' };
const CHECKED_AT = new Date('2026-12-28T10:00:00.000Z');
const OPEN_REPAIR: SkillOpenRepair = {
    taskId: 'task-1',
    taskSlug: 'T-1',
    agentId: AGENT,
    agentName: 'Wren',
    openedAt: '2026-12-28T11:00:00.000Z',
    openedById: 'u1',
};

function skillRow() {
    return {
        id: SKILL,
        title: 'Weekly report',
        readiness: 'missing_requirements',
        readinessDetail: null,
        readinessCheckedAt: CHECKED_AT,
        disabledAt: null,
        reviewState: null,
    };
}

function build(change: Record<string, unknown>) {
    const repairs = {
        repair: jest.fn(async () => ({ skill: skillRow(), change, openRepair: OPEN_REPAIR })),
        openRepairsOf: jest.fn(async () => new Map([[SKILL, OPEN_REPAIR]])),
    };
    const scope = { getScope: () => SCOPE };
    const controller = new SkillRepairController(repairs as never, scope as never);
    return { controller, repairs };
}

async function read(body: Record<string, unknown>): Promise<RepairSkillDto> {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    return pipe.transform(body, { type: 'body', metatype: RepairSkillDto });
}

describe('POST /api/skills/:id/repair', () => {
    it('asks for the repair in the workspace of the request and answers with the Skill after it', async () => {
        const { controller, repairs } = build({
            taskId: 'task-1',
            runId: 'run-1',
            runState: 'started',
        });

        const answer = await controller.repair(
            AUTH,
            SKILL,
            await read({ action: 'delegate', agentId: AGENT }),
        );

        expect(repairs.repair).toHaveBeenCalledWith(
            'u1',
            SKILL,
            expect.objectContaining({ action: 'delegate', agentId: AGENT }),
            SCOPE,
        );
        expect(answer).toEqual({
            action: 'delegate',
            taskId: 'task-1',
            runId: 'run-1',
            runState: 'started',
            readiness: {
                id: SKILL,
                readiness: 'missing_requirements',
                readinessDetail: null,
                readinessCheckedAt: CHECKED_AT,
                cardState: 'missing_requirements',
                openRepair: OPEN_REPAIR,
            },
        });
    });

    it('marks the verdict as old when the check did not finish', async () => {
        const { controller } = build({ isStale: true });

        const answer = await controller.repair(AUTH, SKILL, await read({ action: 'recheck' }));

        expect(answer.readiness).toMatchObject({ cardState: 'check_failed', stale: true });
    });

    it('lets a fleet run check a Skill again, but not start another Agent', async () => {
        const { controller, repairs } = build({});
        const fleetRun = { fleetRunCredential: { jobId: 'job-1' } };
        const delegate = await read({ action: 'delegate', agentId: AGENT });

        await expect(controller.repair(AUTH, SKILL, delegate, fleetRun)).rejects.toMatchObject({
            status: 403,
        });
        expect(repairs.repair).not.toHaveBeenCalled();

        const recheck = await read({ action: 'recheck' });
        await controller.repair(AUTH, SKILL, recheck, fleetRun);
        expect(repairs.repair).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['an action it does not know', { action: 'delete' }],
        ['an attach without a target', { action: 'attach' }],
        ['an attach to an Agent it does not name', { action: 'attach', targetType: 'agent' }],
        ['a delegation without an Agent', { action: 'delegate' }],
    ])('refuses %s', async (_name, body) => {
        await expect(read(body)).rejects.toMatchObject({ status: 400 });
    });

    it('attaches to the whole workspace without a target id', async () => {
        await expect(read({ action: 'attach', targetType: 'tenant' })).resolves.toMatchObject({
            targetType: 'tenant',
        });
    });
});

describe('the open repair of a Skill', () => {
    function shelf() {
        const { repairs } = build({});
        const skills = {
            findByUserIdFiltered: jest.fn(async () => ({
                rows: [skillRow(), { ...skillRow(), id: 'skill-2' }],
                total: 2,
            })),
            findByIdAndUser: jest.fn(async () => skillRow()),
            countsByCardState: jest.fn(async () => ({})),
        };
        const service = { getOne: jest.fn(async () => skillRow()) };
        const unused = undefined as never;
        const controller = new SkillsController(
            skills as never,
            unused,
            service as never,
            unused,
            unused,
            unused,
            undefined,
            undefined,
            undefined,
            undefined,
            { getScope: () => SCOPE } as never,
            undefined,
            repairs as never,
        );
        return { controller, repairs };
    }

    it('stands on its row of the shelf, read once for all rows', async () => {
        const { controller, repairs } = shelf();

        const { data } = await controller.list(AUTH, {});

        expect(data.map((row) => row.openRepair)).toEqual([OPEN_REPAIR, null]);
        expect(repairs.openRepairsOf).toHaveBeenCalledTimes(1);
    });

    it('stands on the Skill itself and on its readiness', async () => {
        const { controller } = shelf();

        await expect(controller.getOne(AUTH, SKILL)).resolves.toMatchObject({
            openRepair: OPEN_REPAIR,
        });
        await expect(controller.getReadiness(AUTH, SKILL)).resolves.toMatchObject({
            openRepair: OPEN_REPAIR,
        });
    });
});
