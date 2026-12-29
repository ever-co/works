import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SkillCaptureStatus } from '@ever-works/contracts';
import type { Skill } from '@/lib/api/skills';

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), refresh: vi.fn() } }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    Link: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
    useRouter: () => router,
}));
vi.mock('@/app/actions/skills', () => ({
    acceptSkillDraftAction: vi.fn(),
    createBindingAction: vi.fn(),
    deleteSkillAction: vi.fn(),
    loadBindingTargetOptionsAction: vi.fn(async () => []),
    skillCaptureStatusAction: vi.fn(),
}));

import {
    acceptSkillDraftAction,
    createBindingAction,
    deleteSkillAction,
    skillCaptureStatusAction,
} from '@/app/actions/skills';
import { SkillReviewBanner } from './SkillReviewBanner';

const RUN = '11111111-1111-4111-8111-111111111111';
const AGENT = '22222222-2222-4222-8222-222222222222';
const SKILL = { id: 's1', reviewState: 'proposed', capturedFromRunId: RUN } as unknown as Skill;
const WRITTEN: SkillCaptureStatus = {
    runId: RUN,
    state: 'needs_review',
    skillId: 's1',
    title: 'Refunds',
    lastOutcome: null,
};

function show(isAttached: boolean, status: SkillCaptureStatus | null = WRITTEN) {
    render(<SkillReviewBanner skill={SKILL} isAttached={isAttached} initialStatus={status} />);
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(acceptSkillDraftAction).mockResolvedValue({ success: true });
});

afterEach(() => {
    vi.useRealTimers();
});

it('accepts a Skill that is attached already with one click', async () => {
    show(true);

    fireEvent.click(screen.getByTestId('skill-accept'));

    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(acceptSkillDraftAction).toHaveBeenCalledWith('s1');
    // Accepted: the block does not wait for the page to be read again.
    expect(screen.queryByTestId('skill-review-banner')).toBeNull();
});

it('offers to attach a Skill nothing uses yet, and attaches it only once', async () => {
    vi.mocked(acceptSkillDraftAction).mockRejectedValueOnce(new Error('no answer'));
    show(false);

    fireEvent.click(screen.getByTestId('skill-accept'));
    expect(acceptSkillDraftAction).not.toHaveBeenCalled();
    fireEvent.change(await screen.findByPlaceholderText('noOptionsPasteUuid'), {
        target: { value: AGENT },
    });
    fireEvent.click(screen.getByTestId('skill-attach-accept'));
    expect((await screen.findByRole('alert')).textContent).toBe('acceptFailed');
    fireEvent.click(screen.getByTestId('skill-attach-accept'));

    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(createBindingAction).toHaveBeenCalledTimes(1);
    expect(createBindingAction).toHaveBeenCalledWith('s1', {
        targetType: 'agent',
        targetId: AGENT,
    });
});

it('asks before it throws a draft away', async () => {
    show(true);

    fireEvent.click(screen.getByTestId('skill-discard'));
    expect(deleteSkillAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('skill-discard-confirm'));

    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(deleteSkillAction).toHaveBeenCalledWith('s1');
});

it('waits for a draft that is still being written, then reads the page again', async () => {
    vi.useFakeTimers();
    vi.mocked(skillCaptureStatusAction).mockResolvedValue(WRITTEN);
    show(true, { ...WRITTEN, state: 'drafting' });

    expect(screen.queryByTestId('skill-accept')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(5_000));

    expect(router.refresh).toHaveBeenCalled();
    expect(screen.getByTestId('skill-accept')).toBeTruthy();
});

it('says what became of a draft that came to nothing, and not that it is being written', async () => {
    vi.useFakeTimers();
    vi.mocked(skillCaptureStatusAction).mockResolvedValue({
        ...WRITTEN,
        state: 'none',
        skillId: null,
        lastOutcome: 'nothing_usable',
    });
    show(true, { ...WRITTEN, state: 'drafting' });
    expect(screen.getByRole('heading').textContent).toBe('writingTitle');

    await act(() => vi.advanceTimersByTimeAsync(5_000));

    expect(screen.getByRole('heading').textContent).toBe('outcomeNothingUsable');
    expect(screen.queryByText('writingBody')).toBeNull();
    expect(screen.queryByTestId('skill-accept')).toBeNull();
});
