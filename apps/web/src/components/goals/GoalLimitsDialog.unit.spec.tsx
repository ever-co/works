import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Goal } from '@/lib/api/goals';

const page = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('next-intl', () => ({
    useLocale: () => page.locale,
    useTranslations: () => (key: string) => key,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
}));
// A native select stands in for the design-system one, labelled by its placeholder.
vi.mock('@/components/ui/select', () => ({
    Select: ({
        value,
        onValueChange,
        placeholder,
        children,
    }: {
        value: string;
        onValueChange: (v: string) => void;
        placeholder?: string;
        children?: React.ReactNode;
    }) => (
        <select
            aria-label={placeholder}
            value={value}
            onChange={(e) => onValueChange(e.target.value)}
        >
            {children}
        </select>
    ),
}));
const updateLimits = vi.fn();
vi.mock('./actions', () => ({
    updateGoalLimitsAction: (...args: unknown[]) => updateLimits(...args),
}));

import { GoalLimitsDialog } from './GoalLimitsDialog';

const goal = (overrides: Partial<Goal> = {}): Goal =>
    ({
        id: 'goal-1',
        spendCapCents: null,
        wallClockLimitHours: null,
        stuckThresholdIterations: null,
        maxConcurrentIterations: null,
        sessionBudgetMinutes: null,
        gracePeriodMinutes: null,
        executionTarget: null,
        plannerModelHint: null,
        workerModelHint: null,
        assignedAgentId: null,
        ...overrides,
    }) as Goal;

const open = (props: {
    goal: Goal;
    agents?: Array<{ id: string; name: string }>;
    missingAgentId?: string | null;
}) =>
    render(
        <GoalLimitsDialog
            open
            onOpenChange={() => undefined}
            onGoalChange={() => undefined}
            {...props}
        />,
    );

const save = async () => {
    fireEvent.click(screen.getByText('save'));
    await waitFor(() => expect(updateLimits).toHaveBeenCalledTimes(1));
    return updateLimits.mock.calls[0]![1] as Record<string, unknown>;
};

describe('GoalLimitsDialog — the spend cap', () => {
    beforeEach(() => {
        updateLimits.mockReset();
        updateLimits.mockResolvedValue(goal());
        page.locale = 'en';
    });

    const spendCap = () => screen.getByLabelText('fields.spendCap');
    const typeSpendCap = (value: string) => fireEvent.change(spendCap(), { target: { value } });

    it.each([
        ['en', '12.5', 1250],
        ['en', '0', 0],
        ['en', '', null],
        ['en', ' ', null],
        ['de', '12,50', 1250],
        ['de', '12.50', 1250],
    ])('sends %s "%s" as %s cents', async (locale, typed, cents) => {
        page.locale = locale;
        open({ goal: goal({ spendCapCents: 700 }) });
        typeSpendCap(typed);
        const input = await save();
        expect(input.spendCapCents).toBe(cents);
    });

    it('asks which amount 1.234 is on a German page before it saves anything', async () => {
        page.locale = 'de';
        open({ goal: goal() });
        typeSpendCap('1.234');
        fireEvent.click(screen.getByText('save'));
        expect(updateLimits).not.toHaveBeenCalled();

        fireEvent.click(within(screen.getByTestId('amount-choice')).getByText('1,23 $'));
        await waitFor(() =>
            expect(updateLimits).toHaveBeenCalledWith(
                'goal-1',
                expect.objectContaining({ spendCapCents: 123 }),
            ),
        );
    });

    it('shows a stored cap with the decimal sign of the page', () => {
        page.locale = 'de';
        open({ goal: goal({ spendCapCents: 1250 }) });
        expect(spendCap()).toHaveDisplayValue('12,5');
    });

    it('keeps the two step buttons, which count in the language of the page', () => {
        page.locale = 'de';
        open({ goal: goal({ spendCapCents: 1250 }) });
        const field = spendCap().parentElement as HTMLElement;

        fireEvent.mouseDown(within(field).getByRole('button', { name: 'increment' }));
        expect(spendCap()).toHaveDisplayValue('12,51');

        fireEvent.mouseDown(within(field).getByRole('button', { name: 'decrement' }));
        expect(spendCap()).toHaveDisplayValue('12,5');
    });

    it.each(['$', '€', 'usd', '.', ',', '-'])(
        'refuses "%s" instead of saving a cap of 0',
        (typed) => {
            open({ goal: goal({ spendCapCents: 1250 }) });
            typeSpendCap(typed);
            fireEvent.click(screen.getByText('save'));
            expect(updateLimits).not.toHaveBeenCalled();
        },
    );

    it('refuses a negative cap', () => {
        open({ goal: goal() });
        typeSpendCap('-5');
        fireEvent.click(screen.getByText('save'));
        expect(updateLimits).not.toHaveBeenCalled();
    });
});

describe('GoalLimitsDialog — the whole numbers', () => {
    const FIELDS = [
        ['fields.wallClock', 'wallClockLimitHours'],
        ['fields.stuckThreshold', 'stuckThresholdIterations'],
        ['fields.maxConcurrentIterations', 'maxConcurrentIterations'],
        ['fields.sessionBudget', 'sessionBudgetMinutes'],
        ['fields.gracePeriod', 'gracePeriodMinutes'],
    ] as const;

    beforeEach(() => {
        updateLimits.mockReset();
        updateLimits.mockResolvedValue(goal());
        page.locale = 'de';
    });

    const type = (label: string, value: string) =>
        fireEvent.change(screen.getByLabelText(label), { target: { value } });

    it.each(FIELDS)('sends 1.200 in %s as twelve hundred', async (label, key) => {
        open({ goal: goal() });
        type(label, '1.200');
        const input = await save();
        expect(input[key]).toBe(1200);
    });

    it.each(FIELDS)('saves nothing while %s holds 1,5', (label) => {
        open({ goal: goal() });
        type(label, '1,5');
        fireEvent.click(screen.getByText('save'));
        expect(updateLimits).not.toHaveBeenCalled();
        expect(screen.getByLabelText(label)).toHaveDisplayValue('1,5');
    });

    it.each(FIELDS)(
        'clears the ceiling when %s is emptied, and keeps a zero',
        async (label, key) => {
            open({ goal: goal({ [key]: 7 }) });
            type(label, '');
            expect((await save())[key]).toBeNull();

            updateLimits.mockClear();
            type(label, '0');
            expect((await save())[key]).toBe(0);
        },
    );
});

describe('GoalLimitsDialog — the routing pin', () => {
    beforeEach(() => {
        updateLimits.mockReset();
        updateLimits.mockResolvedValue(goal());
    });

    it('leaves an unchanged pin out — a pinned Agent deleted since answered 404 on every save', async () => {
        open({ goal: goal({ assignedAgentId: 'deleted-agent' }), agents: [] });
        const input = await save();
        expect(input).not.toHaveProperty('assignedAgentId');
    });

    it('sends a changed pin', async () => {
        open({
            goal: goal({ assignedAgentId: null }),
            agents: [{ id: 'agent-1', name: 'Builder' }],
        });
        fireEvent.change(screen.getByLabelText('fields.assignedAgentNone'), {
            target: { value: 'agent-1' },
        });
        const input = await save();
        expect(input.assignedAgentId).toBe('agent-1');
    });

    it('still sends null to unpin', async () => {
        open({
            goal: goal({ assignedAgentId: 'agent-1' }),
            agents: [{ id: 'agent-1', name: 'Builder' }],
        });
        fireEvent.change(screen.getByLabelText('fields.assignedAgentNone'), {
            target: { value: '' },
        });
        const input = await save();
        expect(input.assignedAgentId).toBeNull();
    });
});

/**
 * Review of #3172 — a pin to an Agent the API answered 404 for read "No pin"
 * while it was still stored (and, with no history, routed the Goal to no
 * Agent). It now reads as a deleted Agent, with a warning, and can be cleared —
 * even when there is no other Agent to offer.
 */
describe('GoalLimitsDialog — a pin to a deleted Agent', () => {
    beforeEach(() => {
        updateLimits.mockReset();
        updateLimits.mockResolvedValue(goal());
    });

    const pinSelect = () => screen.getByLabelText('fields.assignedAgentNone') as HTMLSelectElement;

    it('shows the stored pin as a deleted Agent, with a warning, even with no Agents left', () => {
        open({
            goal: goal({ assignedAgentId: 'gone-agent' }),
            agents: [],
            missingAgentId: 'gone-agent',
        });
        expect(pinSelect().value).toBe('gone-agent');
        expect(pinSelect().selectedOptions[0]?.textContent).toBe('fields.assignedAgentDeleted');
        expect(screen.getByTestId('goal-limits-pin-deleted').textContent).toBe(
            'fields.assignedAgentDeletedHelp',
        );
    });

    it('lets the owner clear it: None sends null and the warning goes', async () => {
        open({
            goal: goal({ assignedAgentId: 'gone-agent' }),
            agents: [{ id: 'agent-1', name: 'Builder' }],
            missingAgentId: 'gone-agent',
        });
        fireEvent.change(pinSelect(), { target: { value: '' } });
        expect(screen.queryByTestId('goal-limits-pin-deleted')).toBeNull();
        const input = await save();
        expect(input.assignedAgentId).toBeNull();
    });

    it('shows an unlisted pin the API did not report missing by its id, without the warning', () => {
        open({ goal: goal({ assignedAgentId: 'agent-x' }), agents: [], missingAgentId: null });
        expect(pinSelect().value).toBe('agent-x');
        expect(pinSelect().selectedOptions[0]?.textContent).toBe('agent-x');
        expect(screen.queryByTestId('goal-limits-pin-deleted')).toBeNull();
    });
});
