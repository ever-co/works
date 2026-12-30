import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Work } from '@/lib/api/types-only';
import { getScheduledSessionBudget } from './session-budget';

const { getFormSchema } = vi.hoisted(() => ({ getFormSchema: vi.fn() }));
vi.mock('@/lib/api', () => ({ itemsGeneratorAPI: { getFormSchema } }));

const BUDGET_FIELD = {
    name: 'per_session_budget_usd',
    type: 'number',
    label: 'Per-Session Budget (USD)',
    validation: { min: 1, max: 500 },
};

function workWithBudget(budget: unknown, rest: Partial<Work> = {}): Work {
    const last_request_data = {
        pluginConfig: { per_session_budget_usd: budget },
        providers: { pipeline: 'claude-managed-agent' },
    };
    return {
        id: 'work-1',
        kind: 'directory',
        configCache: { metadata: { last_request_data } },
        ...rest,
    } as unknown as Work;
}

describe('getScheduledSessionBudget', () => {
    beforeEach(() => {
        getFormSchema.mockReset();
        getFormSchema.mockImplementation(async (_workId: string, pipelineId?: string) => ({
            pluginFields: pipelineId === 'claude-managed-agent' ? [BUDGET_FIELD] : [],
        }));
    });

    it('answers the budget of the last generation, which the next run uses again', async () => {
        await expect(getScheduledSessionBudget(workWithBudget(15))).resolves.toBe(15);
        expect(getFormSchema).toHaveBeenCalledWith('work-1', 'claude-managed-agent');
    });

    it('answers the highest budget the pipeline allows when more is stored', async () => {
        await expect(getScheduledSessionBudget(workWithBudget(1000))).resolves.toBe(500);
    });

    it('answers nothing when the schedule runs a pipeline without a budget', async () => {
        const budget = getScheduledSessionBudget(workWithBudget(15), {
            pipeline: 'standard-pipeline',
        });
        await expect(budget).resolves.toBeNull();
    });

    it.each([undefined, null, 0, -5, '15'])('asks nothing when %s is stored', async (stored) => {
        await expect(getScheduledSessionBudget(workWithBudget(stored))).resolves.toBeNull();
        expect(getFormSchema).not.toHaveBeenCalled();
    });

    it('answers nothing for a Work that only follows its source', async () => {
        const sourceRepository = { type: 'awesome_readme' } as Work['sourceRepository'];
        const work = workWithBudget(15, { sourceRepository });
        await expect(getScheduledSessionBudget(work)).resolves.toBeNull();
    });

    it('answers nothing while the pipelines cannot be read', async () => {
        getFormSchema.mockRejectedValue(new Error('unavailable'));
        await expect(getScheduledSessionBudget(workWithBudget(15))).resolves.toBeNull();
    });
});
