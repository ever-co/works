import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Mission } from '@/lib/api/missions';

vi.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: () => (key: string) => key,
}));

vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));

const toastError = vi.fn();
vi.mock('sonner', () => ({
    toast: { success: vi.fn(), error: (...args: unknown[]) => toastError(...args) },
}));

const updateMissionAction = vi.fn();
vi.mock('@/app/actions/dashboard/missions', () => ({
    updateMissionAction: (...args: unknown[]) => updateMissionAction(...args),
}));

import { MissionRunBudgetField } from './MissionRunBudgetField';

function mission(guardrailsOverride: Mission['guardrailsOverride']): Mission {
    return { id: 'm1', title: 'Grow Bookings', guardrailsOverride } as Mission;
}

function save(shown: Mission, typed: string) {
    const onMissionChange = vi.fn();
    render(<MissionRunBudgetField mission={shown} onMissionChange={onMissionChange} />);
    const field = screen.getByLabelText('label');
    fireEvent.change(field, { target: { value: typed } });
    fireEvent.click(screen.getByTestId('mission-run-budget-save'));
    return onMissionChange;
}

beforeEach(() => {
    vi.clearAllMocks();
    updateMissionAction.mockImplementation(async (_id: string, input: Partial<Mission>) => ({
        ...mission(null),
        ...input,
    }));
});

describe('MissionRunBudgetField', () => {
    it('shows the stored cap', () => {
        const capped = mission({ maxBudgetCentsPerRun: 500 });
        render(<MissionRunBudgetField mission={capped} onMissionChange={vi.fn()} />);
        expect(screen.getByLabelText('label')).toHaveValue('5');
    });

    it('saves the amount in cents and keeps the other guardrails', async () => {
        const onMissionChange = save(mission({ maxWorksPerRun: 3 }), '7.50');

        await waitFor(() => expect(onMissionChange).toHaveBeenCalled());
        expect(updateMissionAction).toHaveBeenCalledWith('m1', {
            guardrailsOverride: { maxWorksPerRun: 3, maxBudgetCentsPerRun: 750 },
        });
    });

    it('an emptied field takes the cap away', async () => {
        const onMissionChange = save(mission({ maxBudgetCentsPerRun: 500 }), '');

        await waitFor(() => expect(onMissionChange).toHaveBeenCalled());
        expect(updateMissionAction).toHaveBeenCalledWith('m1', { guardrailsOverride: null });
    });

    it('asks for an amount instead of saving a text that is none', () => {
        save(mission(null), 'five');

        expect(toastError).toHaveBeenCalledWith('amountNeeded');
        expect(updateMissionAction).not.toHaveBeenCalled();
    });
});
