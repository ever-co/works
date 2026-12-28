import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type {
    ChecklistContext,
    ChecklistResponse,
    MilestoneRecord,
    OnboardingMilestoneKey,
} from '@ever-works/contracts/api';

import messages from '../../../messages/en.json';

const actions = vi.hoisted(() => ({
    getChecklist: vi.fn(),
    skipMilestone: vi.fn(),
    unskipMilestone: vi.fn(),
    hideChecklist: vi.fn(),
    dismissChecklist: vi.fn(),
}));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('sonner', () => ({ toast: toasts }));
vi.mock('@/app/actions/onboarding/checklist', () => actions);
vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));
vi.mock('@/components/onboarding/steps/RosterStep', () => ({
    RosterStep: () => <p>the roster step</p>,
}));

import { SetupChecklistCard } from './SetupChecklistCard';
import { CHECKLIST_REFRESH_MS, type InitialChecklist } from './use-setup-checklist';

type Milestones = Partial<Record<OnboardingMilestoneKey, MilestoneRecord>>;

const DONE: MilestoneRecord = { status: 'done' };
const PENDING: MilestoneRecord = { status: 'pending' };
const SKIPPED: MilestoneRecord = { status: 'skipped' };

function checklist(
    milestones: Milestones = {},
    context: Partial<ChecklistContext> = {},
    over: Partial<ChecklistResponse> = {},
): ChecklistResponse {
    const all = {
        connectProvider: PENDING,
        meetAgents: PENDING,
        shipTask: PENDING,
        resolveDecision: PENDING,
        scheduleJob: PENDING,
        ...milestones,
    };
    const records = Object.values(all);
    const skippedCount = records.filter((record) => record.status === 'skipped').length;
    return {
        milestones: all,
        doneCount: records.filter((record) => record.status === 'done').length,
        applicableCount: records.length - skippedCount,
        skippedCount,
        hidden: false,
        dismissed: false,
        completedAt: null,
        evaluatedAt: '2026-09-14T06:00:00.000Z',
        context: {
            openDecisions: 0,
            rosterAgentCount: 0,
            hasProvider: false,
            providerCheckedAt: null,
            canCreateAgents: true,
            ...context,
        },
        ...over,
    };
}

function ui(initial: InitialChecklist) {
    return (
        <NextIntlClientProvider locale="en" messages={messages}>
            <SetupChecklistCard initial={initial} />
        </NextIntlClientProvider>
    );
}

const answers = (data: ChecklistResponse) => ({ success: true, data });
const row = (milestone: OnboardingMilestoneKey) =>
    within(screen.getByTestId(`setup-milestone-${milestone}`));

beforeEach(() => {
    vi.resetAllMocks();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('SetupChecklistCard', () => {
    it('lists the five steps with their state, and each open one leads to its place', () => {
        render(ui(checklist({ connectProvider: DONE }, { openDecisions: 1 })));

        expect(screen.getAllByRole('listitem')).toHaveLength(5);
        expect(screen.getByTestId('setup-counter')).toHaveTextContent('1 of 5');
        expect(row('connectProvider').getByText('Done')).toBeInTheDocument();
        expect(row('connectProvider').queryByRole('link')).toBeNull();
        expect(row('shipTask').getByRole('link', { name: 'Create a task' })).toHaveAttribute(
            'href',
            '/tasks/new',
        );
        // The open decisions are what My Decisions shows by default.
        expect(
            row('resolveDecision').getByRole('link', { name: 'Open decisions' }),
        ).toHaveAttribute('href', '/inbox?view=decisions');
        expect(row('scheduleJob').getByRole('link', { name: 'Open schedules' })).toHaveAttribute(
            'href',
            '/activity?view=schedules',
        );
    });

    it('offers no button when nothing waits for an approval', () => {
        render(ui(checklist({}, { openDecisions: 0 })));

        expect(row('resolveDecision').queryByRole('link')).toBeNull();
        expect(row('resolveDecision').getByText('Nothing to approve yet')).toBeVisible();
    });

    it('opens the roster step on this page, and reads the checklist again when it closes', async () => {
        actions.getChecklist.mockResolvedValue(answers(checklist({ meetAgents: DONE })));
        render(ui(checklist()));

        fireEvent.click(row('meetAgents').getByRole('button', { name: 'Set up my agents' }));
        expect(await screen.findByText('the roster step')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        await waitFor(() => expect(row('meetAgents').getByText('Done')).toBeInTheDocument());
    });

    it('tells a person who may not add agents who has to do it', () => {
        render(ui(checklist({}, { canCreateAgents: false })));

        expect(row('meetAgents').queryByRole('button', { name: 'Set up my agents' })).toBeNull();
        expect(row('meetAgents').getByText('Waiting on an admin')).toBeInTheDocument();
    });

    it('says when a step could not be checked', () => {
        render(ui(checklist({ scheduleJob: { status: 'pending', unknown: true } })));
        expect(row('scheduleJob').getByText("Couldn't check")).toBeInTheDocument();
    });

    it('takes a step out of the count and puts it back', async () => {
        actions.skipMilestone.mockResolvedValue(answers(checklist({ scheduleJob: SKIPPED })));
        actions.unskipMilestone.mockResolvedValue(answers(checklist()));
        render(ui(checklist()));

        fireEvent.click(row('scheduleJob').getByRole('button', { name: 'Not for me' }));
        const undo = await row('scheduleJob').findByRole('button', { name: 'Undo' });
        expect(actions.skipMilestone).toHaveBeenCalledWith('scheduleJob');
        expect(screen.getByTestId('setup-counter')).toHaveTextContent('0 of 4 · 1 skipped');

        fireEvent.click(undo);
        await waitFor(() =>
            expect(screen.getByTestId('setup-counter')).toHaveTextContent('0 of 5'),
        );
    });

    it('goes away when it is hidden, and says where to find it again', async () => {
        actions.hideChecklist.mockResolvedValue(answers(checklist({}, {}, { hidden: true })));
        render(ui(checklist()));

        fireEvent.click(screen.getByRole('button', { name: 'Hide this' }));
        await waitFor(() => expect(screen.queryByTestId('home-block-setup')).toBeNull());
        expect(toasts.success).toHaveBeenCalledWith(messages.dashboard.getSetUp.hidden);
    });

    it('stays as it was and says so when a change could not be saved', async () => {
        actions.hideChecklist.mockResolvedValue({ success: false, error: 'no' });
        render(ui(checklist()));

        fireEvent.click(screen.getByRole('button', { name: 'Hide this' }));
        await waitFor(() => expect(toasts.error).toHaveBeenCalled());
        expect(screen.getAllByRole('listitem')).toHaveLength(5);
    });

    it('collapses to one line once every step that applies is done', () => {
        render(
            ui(
                checklist({
                    connectProvider: DONE,
                    meetAgents: DONE,
                    shipTask: DONE,
                    resolveDecision: DONE,
                    scheduleJob: SKIPPED,
                }),
            ),
        );

        expect(screen.queryByRole('listitem')).toBeNull();
        expect(screen.getByText(messages.dashboard.getSetUp.completedLine)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
    });

    it('shows nothing when it was put away', () => {
        const { container, rerender } = render(ui(checklist({}, {}, { dismissed: true })));
        expect(container).toBeEmptyDOMElement();

        // Help brought it back, and the page was rendered again.
        rerender(ui(checklist()));
        expect(screen.getAllByRole('listitem')).toHaveLength(5);
    });

    it('asks itself when Help brought it back and the new page had no answer', async () => {
        actions.getChecklist.mockResolvedValue(answers(checklist()));
        const { rerender } = render(ui(checklist({}, {}, { hidden: true })));

        rerender(ui(undefined));
        await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(5));
    });

    it('asks itself when the page went out without an answer, and offers a retry', async () => {
        actions.getChecklist.mockResolvedValueOnce({ success: false, error: 'no' });
        render(ui(undefined));
        expect(screen.getByTestId('home-block-setup-skeleton')).toBeInTheDocument();

        const retry = await screen.findByRole('button', { name: 'Retry' });
        actions.getChecklist.mockResolvedValueOnce(answers(checklist()));
        fireEvent.click(retry);
        await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(5));
    });

    it('looks again once a minute, and keeps what it shows when that fails', async () => {
        vi.useFakeTimers();
        actions.getChecklist.mockRejectedValueOnce(new Error('offline'));
        actions.getChecklist.mockResolvedValueOnce(answers(checklist({ shipTask: DONE })));
        render(ui(checklist()));

        await act(() => vi.advanceTimersByTimeAsync(CHECKLIST_REFRESH_MS));
        expect(actions.getChecklist).toHaveBeenCalledTimes(1);
        expect(screen.getAllByRole('listitem')).toHaveLength(5);

        await act(() => vi.advanceTimersByTimeAsync(CHECKLIST_REFRESH_MS));
        expect(row('shipTask').getByText('Done')).toBeInTheDocument();
    });
});
