import { ConflictException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { Goal, GoalStatus } from '../../entities/goal.entity';
import type { GoalMetricSample } from '../../entities/goal-metric-sample.entity';
import type { MetricsFacadeService } from '../../facades/metrics.facade';
import { GoalEvaluationService } from '../goal-evaluation.service';

/** A Goal on the built-in Work source, as campaign activation has always written it. */

function campaignGoal(overrides: Partial<Goal> = {}): Goal {
    return {
        id: 'g1',
        userId: 'u1',
        goalKind: 'metric',
        metricSource: {
            pluginId: 'work-metrics',
            metricId: 'conversions',
            params: { workId: 'w1' },
        },
        comparator: 'gte',
        targetValue: 25,
        unit: 'demos',
        window: 'month',
        baselineValue: null,
        currentValue: null,
        status: GoalStatus.ACTIVE,
        outcome: null,
        ...overrides,
    } as Goal;
}

function setup() {
    const goals = { save: jest.fn(async (goal: Goal) => goal), update: jest.fn() };
    const samples = { insert: jest.fn(async () => undefined) };
    const metrics = {
        getMetricValue: jest.fn(async () => ({
            value: 12,
            unit: 'count',
            at: '2026-12-28T10:00:00.000Z',
        })),
        getWorkMetricStatus: jest.fn(async () => ({ state: 'ready' })),
    };
    const service = new GoalEvaluationService(
        goals as unknown as Repository<Goal>,
        samples as unknown as Repository<GoalMetricSample>,
        metrics as unknown as MetricsFacadeService,
    );
    return { goals, samples, metrics, service };
}

describe('GoalEvaluationService: a Goal that measures a Work', () => {
    it('records what the source answers', async () => {
        const { service, samples } = setup();
        const goal = campaignGoal();

        const entry = await service.evaluateOne(goal);

        expect(entry).toEqual({ goalId: 'g1', outcome: 'evaluated', value: 12 });
        expect(samples.insert).toHaveBeenCalledWith(expect.objectContaining({ value: 12 }));
    });

    it('writes no sample and changes nothing while analytics is not connected', async () => {
        const { service, samples, metrics } = setup();
        metrics.getMetricValue.mockRejectedValue(new ConflictException('Connect analytics'));
        const goal = campaignGoal();

        await expect(service.evaluateOne(goal)).rejects.toThrow('Connect analytics');

        expect(samples.insert).not.toHaveBeenCalled();
        expect(goal.currentValue).toBeNull();
        expect(goal.status).toBe(GoalStatus.ACTIVE);
    });

    it("measures the Goal's own Work when the source names none", async () => {
        const { service, metrics } = setup();
        const metricSource = { pluginId: 'work-metrics', metricId: 'open-tasks' };

        await service.evaluateOne(campaignGoal({ metricSource, workId: 'w2' }));

        expect(metrics.getMetricValue).toHaveBeenCalledWith(
            'work-metrics',
            { metricId: 'open-tasks', window: 'month', params: { workId: 'w2' } },
            { userId: 'u1' },
        );
    });

    it("never hands the Goal's Work to a plugin", async () => {
        const { service, metrics } = setup();
        const metricSource = { pluginId: 'stripe-metrics', metricId: 'income' };

        await service.evaluateOne(campaignGoal({ metricSource, workId: 'w2' }));

        expect(metrics.getMetricValue).toHaveBeenCalledWith(
            'stripe-metrics',
            { metricId: 'income', window: 'month' },
            { userId: 'u1' },
        );
    });

    it('checks the source of a Work Goal only', async () => {
        const { service, metrics } = setup();
        const metricSource = { pluginId: 'stripe-metrics', metricId: 'income' };

        expect(await service.metricSourceStatus(campaignGoal())).toEqual({ state: 'ready' });
        expect(await service.metricSourceStatus(campaignGoal({ metricSource }))).toMatchObject({
            state: 'notChecked',
        });
        expect(metrics.getWorkMetricStatus).toHaveBeenCalledTimes(1);
    });
});
