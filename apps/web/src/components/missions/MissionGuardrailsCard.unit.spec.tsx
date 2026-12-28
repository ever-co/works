import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import en from '../../../messages/en.json';
import de from '../../../messages/de.json';
import type { Mission } from '@/lib/api/missions';

/** The Mission page's Guardrails box: the values in words, the form, and what a save sends. */

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

const updateMissionAction = vi.fn();
vi.mock('@/app/actions/dashboard/missions', () => ({
    updateMissionAction: (...args: unknown[]) => updateMissionAction(...args),
}));

const toastError = vi.fn();
vi.mock('sonner', () => ({
    toast: { success: vi.fn(), error: (...args: unknown[]) => toastError(...args) },
}));

import { MissionGuardrailsCard } from './MissionGuardrailsCard';

type Stored = Mission['guardrailsOverride'];

function mission(guardrailsOverride: Stored, outputMode: Mission['outputMode'] = 'tasks'): Mission {
    return {
        id: 'm1',
        title: 'Weekly recipes',
        description: '',
        type: 'scheduled',
        status: 'active',
        schedule: '0 9 * * *',
        missionRepoGitProvider: null,
        missionRepoId: null,
        missionRepoUrl: null,
        missionTemplateRepo: null,
        sourceMissionId: null,
        autoBuildWorks: false,
        outstandingIdeasCap: null,
        guardrailsOverride,
        outputMode,
        lastRunAt: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
    } as Mission;
}

function Page({ initial, canEdit }: { initial: Mission; canEdit: boolean }) {
    const [shown, setShown] = useState(initial);
    return <MissionGuardrailsCard mission={shown} canEdit={canEdit} onMissionChange={setShown} />;
}

function open(initial: Mission, { canEdit = true, locale = 'en' } = {}) {
    const messages = locale === 'de' ? de : en;
    render(
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
            <Page initial={initial} canEdit={canEdit} />
        </NextIntlClientProvider>,
    );
}

function typeAmount(text: string) {
    const field = screen.getByRole('textbox');
    fireEvent.change(field, { target: { value: text } });
}

beforeEach(() => {
    vi.clearAllMocks();
    updateMissionAction.mockImplementation(
        async (_id: string, input: { guardrailsOverride: Stored }) =>
            mission(input.guardrailsOverride),
    );
});

describe('MissionGuardrailsCard', () => {
    it('says so when nothing is set, then saves both guardrails and shows them in words', async () => {
        open(mission(null));
        expect(screen.getByText(/^No guardrails are set/)).toBeTruthy();

        fireEvent.click(screen.getByText('Edit guardrails'));
        fireEvent.click(screen.getByLabelText('Require approval before new Tasks start'));
        typeAmount('3');
        fireEvent.click(screen.getByText('Save'));

        await waitFor(() =>
            expect(updateMissionAction).toHaveBeenCalledWith('m1', {
                guardrailsOverride: {
                    requireApprovalBeforeCreate: true,
                    maxBudgetCentsPerRun: 300,
                },
            }),
        );
        expect(
            await screen.findByText('New Tasks wait in Backlog for your approval.'),
        ).toBeTruthy();
        expect(
            screen.getByText('A run on one of your computers can spend at most $3.'),
        ).toBeTruthy();
    });

    it('reads an amount with a comma on a German page', async () => {
        open(mission(null), { locale: 'de' });

        fireEvent.click(screen.getByText('Guardrails bearbeiten'));
        typeAmount('2,50');
        fireEvent.click(screen.getByText(de.dashboard.missionDetail.guardrails.save));

        await waitFor(() =>
            expect(updateMissionAction).toHaveBeenCalledWith('m1', {
                guardrailsOverride: { maxBudgetCentsPerRun: 250 },
            }),
        );
    });

    it('removes one guardrail and keeps everything else that is stored', async () => {
        open(
            mission({
                requireApprovalBeforeCreate: true,
                maxBudgetCentsPerRun: 500,
                maxWorksPerRun: 2,
            }),
        );
        expect(screen.getByText(/also stores other guardrails/)).toBeTruthy();

        fireEvent.click(screen.getAllByText('Remove')[1]);

        await waitFor(() =>
            expect(updateMissionAction).toHaveBeenCalledWith('m1', {
                guardrailsOverride: { requireApprovalBeforeCreate: true, maxWorksPerRun: 2 },
            }),
        );
        await waitFor(() => expect(screen.getAllByText('Remove')).toHaveLength(1));
    });

    it('stores nothing once the last guardrail is gone', async () => {
        open(mission({ maxBudgetCentsPerRun: 500 }));

        fireEvent.click(screen.getByText('Edit guardrails'));
        typeAmount('');
        fireEvent.click(screen.getByText('Save'));

        await waitFor(() =>
            expect(updateMissionAction).toHaveBeenCalledWith('m1', { guardrailsOverride: null }),
        );
    });

    it('asks for an amount instead of storing a zero', () => {
        open(mission(null));

        fireEvent.click(screen.getByText('Edit guardrails'));
        typeAmount('0');
        fireEvent.click(screen.getByText('Save'));

        expect(toastError).toHaveBeenCalledWith(
            'Max budget per run: enter a value from $0.01 to $10,000',
        );
        expect(updateMissionAction).not.toHaveBeenCalled();
    });

    it('keeps the form and what was typed when the save fails', async () => {
        updateMissionAction.mockRejectedValue(new Error(''));
        open(mission(null, 'ideas'));

        fireEvent.click(screen.getByText('Edit guardrails'));
        expect(screen.getByText(/counts only when this Mission files Tasks/)).toBeTruthy();
        typeAmount('7');
        fireEvent.click(screen.getByText('Save'));

        await waitFor(() => expect(toastError).toHaveBeenCalled());
        expect(screen.getByRole('textbox')).toHaveValue('7');
    });

    it('only shows the values to a colleague', () => {
        open(mission({ requireApprovalBeforeCreate: true }), { canEdit: false });

        expect(screen.getByText('New Tasks wait in Backlog for your approval.')).toBeTruthy();
        expect(screen.queryByText('Edit guardrails')).toBeNull();
        expect(screen.queryByText('Remove')).toBeNull();
    });
});
