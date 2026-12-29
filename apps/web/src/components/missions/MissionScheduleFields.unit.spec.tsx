import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'en',
}));

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const updateMock = vi.fn();
vi.mock('@/app/actions/dashboard/missions', () => ({
    updateMissionAction: (...args: unknown[]) => updateMock(...args),
    updateMissionDetailsAction: vi.fn(),
}));

vi.mock('@/app/actions/dashboard/work-proposals', () => ({ dismissProposalAction: vi.fn() }));
vi.mock('./MissionTeamPanel', () => ({ MissionTeamPanel: () => null }));
vi.mock('./MissionSpendHistory', () => ({ MissionSpendHistory: () => null }));
vi.mock('./MissionLiveRunsPanel', () => ({ MissionLiveRunsPanel: () => null }));
vi.mock('./MissionActivityPanel', () => ({ MissionActivityPanel: () => null }));

import { MissionDetailClient } from './MissionDetailClient';
import type { Mission } from '@/lib/api/missions';

function mkMission(overrides: Partial<Mission> = {}): Mission {
    return {
        id: 'm1',
        title: 'Weekly news round-up',
        description: 'd',
        type: 'one-shot',
        status: 'active',
        schedule: null,
        autoBuildWorks: false,
        outstandingIdeasCap: null,
        guardrailsOverride: null,
        missionTemplateRepo: null,
        missionRepo: null,
        sourceMissionId: null,
        createdAt: '2026-05-24T00:00:00Z',
        updatedAt: '2026-05-24T00:00:00Z',
        ...overrides,
    };
}

const open = (overrides: Partial<Mission> = {}, canEdit = true) =>
    render(<MissionDetailClient mission={mkMission(overrides)} ideas={[]} canEdit={canEdit} />);

const choose = (option: 'typeOneShot' | 'typeScheduled') => {
    fireEvent.click(screen.getByTestId('mission-type-select'));
    fireEvent.click(screen.getByRole('option', { name: option }));
};

const save = () => fireEvent.click(screen.getByText('actions.saveSettings'));

describe('one time or on a schedule, in the settings of a Mission', () => {
    beforeEach(() => updateMock.mockReset());

    it('turns a one-time Mission into a scheduled one', async () => {
        updateMock.mockResolvedValue(mkMission({ type: 'scheduled', schedule: '0 9 * * 1' }));
        open();
        choose('typeScheduled');
        const field = screen.getByLabelText('fields.schedule');
        fireEvent.change(field, { target: { value: ' 0 9 * * 1 ' } });
        save();
        expect(updateMock).toHaveBeenCalledWith('m1', {
            type: 'scheduled',
            schedule: '0 9 * * 1',
            autoBuildWorks: false,
            outstandingIdeasCap: null,
        });
        await waitFor(() => expect(screen.getByText('badges.scheduled')).toBeTruthy());
        expect(screen.queryByTestId('mission-type-note')).toBeNull();
    });

    it('says before saving that the schedule goes, then clears it', () => {
        updateMock.mockResolvedValue(mkMission());
        open({ type: 'scheduled', schedule: '0 9 * * 1' });
        expect(screen.queryByTestId('mission-type-note')).toBeNull();
        choose('typeOneShot');
        const note = screen.getByTestId('mission-type-note');
        expect(note.textContent).toBe('scheduleSwitch.removesSchedule');
        expect(screen.queryByLabelText('fields.schedule')).toBeNull();
        save();
        const saved = expect.objectContaining({ type: 'one-shot', schedule: null });
        expect(updateMock).toHaveBeenCalledWith('m1', saved);
    });

    it('asks for the schedule instead of saving without one', () => {
        open();
        choose('typeScheduled');
        expect(screen.queryByRole('alert')).toBeNull();
        save();
        expect(updateMock).not.toHaveBeenCalled();
        expect(screen.getByRole('alert').textContent).toBe('scheduleRequired');
        const field = screen.getByLabelText('fields.schedule');
        fireEvent.change(field, { target: { value: '0 9 * * 1' } });
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('saves another setting of a one-time Mission without naming the type', () => {
        updateMock.mockResolvedValue(mkMission({ autoBuildWorks: true }));
        open();
        fireEvent.click(screen.getByLabelText('fields.autoBuildWorks'));
        save();
        expect(updateMock).toHaveBeenCalledWith('m1', {
            schedule: null,
            autoBuildWorks: true,
            outstandingIdeasCap: null,
        });
    });

    it.each([
        ['paused', 'scheduleSwitch.notActive'],
        ['failed', 'scheduleSwitch.notActive'],
        ['completed', 'scheduleSwitch.completed'],
    ] as const)('says when a %s Mission would follow the schedule', (status, text) => {
        open({ status });
        choose('typeScheduled');
        expect(screen.getByTestId('mission-type-note').textContent).toBe(text);
    });

    it('offers the choice only to the person who may change the Mission', () => {
        open({ type: 'scheduled', schedule: '0 9 * * 1' }, false);
        expect(screen.queryByTestId('mission-type-select')).toBeNull();
        expect(screen.getByLabelText('fields.schedule')).toBeTruthy();
    });
});
