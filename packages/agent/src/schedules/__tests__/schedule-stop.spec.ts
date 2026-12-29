import { SchedulesService } from '../schedules.service';
import { stopOfNodeSchedule } from '../schedule-stop';
import { WorkSchedulePauseReason } from '../../entities/work-schedule.entity';
import { GenerateStatusType, WorkScheduleCadence, WorkScheduleStatus } from '../../entities/types';

const SCOPE = { userId: 'user-1', organizationId: null };
const STOPPED_AT = new Date('2026-12-01T09:00:00.000Z');

const workSchedule = (id: string, over: object, work: object = {}) => ({
    id,
    workId: id,
    work: { id, name: id, ...work },
    cadence: WorkScheduleCadence.DAILY,
    nextRunAt: null,
    lastRunAt: null,
    lastRunStatus: null,
    failureCount: 0,
    status: WorkScheduleStatus.PAUSED,
    ...over,
});

const recurringTask = (id: string, over: object) => ({
    id,
    title: id,
    recurrenceRule: 'FREQ=WEEKLY',
    recurrencePausedAt: STOPPED_AT,
    recurrenceFailureStreak: 5,
    ...over,
});

function build(workSchedules: unknown[], tasks: unknown[] = []) {
    const query = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue(workSchedules),
    };
    const rows = (found: unknown[]) => ({ find: jest.fn().mockResolvedValue(found) }) as never;
    return new SchedulesService(
        rows(tasks),
        rows([]),
        { createQueryBuilder: () => query } as never,
        rows([]),
        rows([]),
        rows([]),
    );
}

describe('a Schedule that stopped without a person', () => {
    it('is the only one `stoppedOnly` returns, each with its reason', async () => {
        const service = build(
            [
                workSchedule('by-plan', {
                    pausedReason: WorkSchedulePauseReason.PLAN,
                    pausedAt: STOPPED_AT,
                }),
                workSchedule('by-failures', {
                    pausedReason: WorkSchedulePauseReason.FAILURES,
                    pausedAt: STOPPED_AT,
                    failureCount: 3,
                }),
                workSchedule('by-source', {
                    pausedReason: WorkSchedulePauseReason.SOURCE,
                    pausedAt: STOPPED_AT,
                }),
                workSchedule('before-and-failed', { lastRunStatus: GenerateStatusType.ERROR }),
                workSchedule('before', {}),
                workSchedule('by-person', {
                    pausedReason: WorkSchedulePauseReason.PERSON,
                    lastRunStatus: GenerateStatusType.ERROR,
                }),
                workSchedule(
                    'whole-work-paused',
                    { pausedReason: WorkSchedulePauseReason.PLAN },
                    { pausedAt: STOPPED_AT },
                ),
                workSchedule('running', { status: WorkScheduleStatus.ACTIVE }),
            ],
            [
                recurringTask('task-by-failures', { recurrenceAutoPausedAt: STOPPED_AT }),
                recurringTask('task-by-person', {}),
            ],
        );

        const page = await service.getPage(SCOPE, { stoppedOnly: true });

        const at = STOPPED_AT.toISOString();
        const stops = Object.fromEntries(page.items.map((row) => [row.ownerId, row.stopped]));
        expect(stops).toEqual({
            'by-plan': { reason: 'plan', at, failures: null },
            'by-failures': { reason: 'failures', at, failures: 3 },
            'by-source': { reason: 'source', at, failures: null },
            'before-and-failed': { reason: 'unknown', at: null, failures: null },
            'task-by-failures': { reason: 'failures', at, failures: 5 },
        });
        expect(page.total).toBe(5);
    });

    it('covers a schedule on a computer that failures paused, and no other pause of it', () => {
        const paused = { enabled: false, pausedAt: '2026-12-01T09:00:00.000Z', failureStreak: 4 };

        expect(stopOfNodeSchedule({ ...paused, pausedReason: 'failures' })).toEqual({
            reason: 'failures',
            at: '2026-12-01T09:00:00.000Z',
            failures: 4,
        });
        expect(stopOfNodeSchedule({ ...paused, pausedReason: 'user' })).toBeNull();
        expect(stopOfNodeSchedule({ ...paused, pausedReason: 'breaker' })).toBeNull();
    });
});
