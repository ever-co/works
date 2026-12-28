import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SkillCaptureStatus } from '@ever-works/contracts';
import type { AgentRunSessionStatus } from '@/lib/api/agents.shared';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, params?: Record<string, string>) => {
        if (!params) return key;
        return `${key}(${Object.values(params).join(',')})`;
    },
}));
vi.mock('@/i18n/navigation', () => ({
    Link: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
}));
vi.mock('@/app/actions/skills', () => ({
    captureSkillFromRunAction: vi.fn(),
    skillCaptureStatusAction: vi.fn(),
    loadBindingTargetOptionsAction: vi.fn(async () => []),
}));

import { captureSkillFromRunAction, skillCaptureStatusAction } from '@/app/actions/skills';
import { SaveRunAsSkill } from './SaveRunAsSkill';

const RUN = '11111111-1111-4111-8111-111111111111';
const AGENT = { id: '22222222-2222-4222-8222-222222222222', name: 'Mira' };
const NONE: SkillCaptureStatus = {
    runId: RUN,
    state: 'none',
    skillId: null,
    title: null,
    lastOutcome: null,
};
const DRAFTING: SkillCaptureStatus = { ...NONE, state: 'drafting', skillId: 's1' };
const WRITTEN: SkillCaptureStatus = { ...DRAFTING, state: 'needs_review', title: 'Refunds' };

function show(status: SkillCaptureStatus | null, runStatus: AgentRunSessionStatus = 'completed') {
    render(
        <SaveRunAsSkill runId={RUN} runStatus={runStatus} agent={AGENT} initialStatus={status} />,
    );
}

beforeEach(() => {
    vi.mocked(captureSkillFromRunAction).mockReset();
    vi.mocked(skillCaptureStatusAction).mockReset();
});

afterEach(() => {
    vi.useRealTimers();
});

it.each([
    ['running', 'unavailableOpen'],
    ['failed', 'unavailableFailed'],
    ['cancelled', 'unavailableFailed'],
] as const)('is off for a %s run and says why', (runStatus, reason) => {
    show(NONE, runStatus);

    expect((screen.getByTestId('run-skill-save') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('run-skill-note').textContent).toBe(reason);
});

it('asks for a draft for the Agent of the run, then shows that it is being written', async () => {
    vi.mocked(captureSkillFromRunAction).mockResolvedValue({ success: true, status: DRAFTING });
    show(NONE);

    fireEvent.click(screen.getByTestId('run-skill-save'));
    fireEvent.click(await screen.findByTestId('skill-capture-submit'));

    await screen.findByTestId('run-skill-drafting');
    expect(captureSkillFromRunAction).toHaveBeenCalledWith({
        runId: RUN,
        ownerType: 'agent',
        ownerId: AGENT.id,
    });
});

it('keeps the form open and says why when the hour is used up', async () => {
    vi.mocked(captureSkillFromRunAction).mockResolvedValue({ success: false, reason: 'tooMany' });
    show(NONE);

    fireEvent.click(screen.getByTestId('run-skill-save'));
    fireEvent.change(await screen.findByLabelText('titleLabel'), { target: { value: 'Refunds' } });
    fireEvent.click(screen.getByTestId('skill-capture-submit'));

    expect((await screen.findByRole('alert')).textContent).toBe('tooMany');
    expect((screen.getByLabelText('titleLabel') as HTMLInputElement).value).toBe('Refunds');
});

it('turns into a link to the Skill once the draft is there', async () => {
    vi.useFakeTimers();
    vi.mocked(skillCaptureStatusAction).mockResolvedValue(WRITTEN);
    show(DRAFTING);

    await act(() => vi.advanceTimersByTimeAsync(5_000));

    expect(screen.getByTestId('run-skill-open').getAttribute('href')).toBe('/skills/s1');
});

it('stops asking after two minutes and lets the person look again', async () => {
    vi.useFakeTimers();
    vi.mocked(skillCaptureStatusAction).mockResolvedValue(DRAFTING);
    show(DRAFTING);

    for (let look = 0; look < 30; look += 1) {
        await act(() => vi.advanceTimersByTimeAsync(5_000));
    }

    expect(skillCaptureStatusAction).toHaveBeenCalledTimes(24);
    fireEvent.click(screen.getByRole('button', { name: 'lookAgain' }));
    expect(screen.getByTestId('run-skill-drafting')).toBeTruthy();
});

it('says that the run held too little, and can be asked again', async () => {
    show({ ...NONE, lastOutcome: 'nothing_usable' });

    await waitFor(() =>
        expect(screen.getByTestId('run-skill-note').textContent).toBe('outcomeNothingUsable'),
    );
    expect((screen.getByTestId('run-skill-save') as HTMLButtonElement).disabled).toBe(false);
});
