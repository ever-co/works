import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

const addTaskPersonAction = vi.fn();
const removeTaskPersonAction = vi.fn();
const decideTaskApprovalAction = vi.fn();
const answerTaskReviewAction = vi.fn();
const listPeopleToAddAction = vi.fn();
vi.mock('@/app/actions/task-people', () => ({
    addTaskPersonAction: (...args: unknown[]) => addTaskPersonAction(...args),
    removeTaskPersonAction: (...args: unknown[]) => removeTaskPersonAction(...args),
    decideTaskApprovalAction: (...args: unknown[]) => decideTaskApprovalAction(...args),
    answerTaskReviewAction: (...args: unknown[]) => answerTaskReviewAction(...args),
    listPeopleToAddAction: (...args: unknown[]) => listPeopleToAddAction(...args),
}));
const refresh = vi.fn();
vi.mock('@/i18n/navigation', () => ({ Link: 'a', useRouter: () => ({ refresh }) }));

import type { TaskPeople } from '@/lib/api/task-people.shared';
import { TaskPeoplePanel } from './TaskPeoplePanel';

const PEOPLE: TaskPeople = {
    assignees: [{ id: 'row-1', type: 'agent', actorId: 'agent-1', name: 'Writer' }],
    reviewers: [
        { id: 'row-2', type: 'user', actorId: 'omar', name: 'Omar', state: 'pending' },
        { id: 'row-3', type: 'user', actorId: 'gone', name: null, state: 'requested-changes' },
    ],
    approvers: [{ id: 'row-4', type: 'user', actorId: 'marie', name: 'Marie', state: 'pending' }],
};

function show(given: {
    people?: TaskPeople | null;
    meId?: string;
    inReview?: boolean;
    canChange?: boolean;
    approvalRequired?: boolean;
}) {
    const { people = PEOPLE, meId = 'marie', inReview = true, canChange = false } = given;
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <TaskPeoplePanel
                taskId="t-1"
                organizationId="org-1"
                inReview={inReview}
                meId={meId}
                canChange={canChange}
                approvalRequired={given.approvalRequired ?? true}
                people={people}
            />
        </NextIntlClientProvider>,
    );
}
const click = (element: HTMLElement) =>
    act(async () => {
        fireEvent.click(element);
    });
const list = (role: string) => within(screen.getByTestId(`task-people-${role}`));

describe('TaskPeoplePanel', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('lists everybody with a part in the Task and says who still has to approve', () => {
        show({});

        expect(list('assignees').getByText('Writer')).toBeInTheDocument();
        expect(list('reviewers').getAllByText('Waiting')).toHaveLength(1);
        expect(list('reviewers').getByText('Name unknown')).toBeInTheDocument();
        expect(list('reviewers').getByText('Changes requested')).toBeInTheDocument();
        expect(list('approvers').getByText('Marie (you)')).toBeInTheDocument();
        expect(list('approvers').getByText('Waiting')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add an assignee' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Remove Writer' })).not.toBeInTheDocument();
    });

    it('lets a person asked for their approval give it', async () => {
        show({});
        decideTaskApprovalAction.mockResolvedValue({ ok: true });

        await click(screen.getByRole('button', { name: 'Approve' }));

        expect(decideTaskApprovalAction).toHaveBeenCalledWith('t-1', 'approved');
        expect(refresh).toHaveBeenCalled();
    });

    it('offers the other answer to a person who already gave one', () => {
        const approver = { ...PEOPLE.approvers[0], state: 'approved' as const };
        show({ people: { ...PEOPLE, approvers: [approver] } });

        expect(screen.getByText('You approved this Task.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
    });

    it('asks nobody else, and nobody before the Task is in review', () => {
        show({ meId: 'omar' });
        show({ inReview: false });

        expect(screen.queryByTestId('task-own-approval')).not.toBeInTheDocument();
    });

    it('lets a person asked to review say that it looks good', async () => {
        show({ meId: 'omar' });
        answerTaskReviewAction.mockResolvedValue({ ok: true });

        await click(screen.getByRole('button', { name: 'Looks good' }));

        expect(answerTaskReviewAction).toHaveBeenCalledWith('t-1', { state: 'approved' });
        expect(refresh).toHaveBeenCalled();
    });

    it('sends what to change, and keeps the text when that fails', async () => {
        show({ meId: 'omar' });
        answerTaskReviewAction.mockResolvedValue({ ok: false, code: 'TASK_REVIEW_NOT_ASKED' });

        await click(screen.getByRole('button', { name: 'Ask for changes' }));
        const words = screen.getByTestId('task-review-feedback');
        fireEvent.change(words, { target: { value: ' Prices are without tax. ' } });
        await click(screen.getByTestId('task-review-confirm'));

        expect(answerTaskReviewAction).toHaveBeenCalledWith('t-1', {
            state: 'requested-changes',
            feedback: 'Prices are without tax.',
        });
        expect(screen.getByRole('alert')).toHaveTextContent(
            messages.dashboard.tasksPage.refusal.reviewNotAsked,
        );
        expect(words).toHaveValue(' Prices are without tax. ');
        expect(refresh).not.toHaveBeenCalled();
    });

    it('shows what a reviewer answered, and waits for nobody outside review', () => {
        const asked = {
            ...PEOPLE.reviewers[1],
            decidedAt: '2026-12-28T10:00:00.000Z',
            feedback: 'Prices are without tax.',
        };
        show({ inReview: false, people: { ...PEOPLE, reviewers: [PEOPLE.reviewers[0], asked] } });

        expect(list('reviewers').getByText('Prices are without tax.')).toBeInTheDocument();
        expect(list('reviewers').getByText(/Dec 28, 2026/)).toBeInTheDocument();
        expect(list('reviewers').queryByText('Waiting')).not.toBeInTheDocument();
        expect(screen.queryByTestId('task-own-review')).not.toBeInTheDocument();
    });

    it('says why an answer was refused', async () => {
        show({});
        decideTaskApprovalAction.mockResolvedValue({ ok: false, code: 'TASK_NOT_IN_REVIEW' });

        await click(screen.getByRole('button', { name: 'Reject' }));

        expect(screen.getByRole('alert')).toHaveTextContent(
            messages.dashboard.tasksPage.refusal.notInReview,
        );
        expect(refresh).not.toHaveBeenCalled();
    });

    it('lets the owner add somebody who is not in the list yet', async () => {
        show({ meId: 'owner', canChange: true });
        listPeopleToAddAction.mockResolvedValue({
            ok: true,
            people: [
                { type: 'user', id: 'marie', name: 'Marie', detail: 'marie@example.com' },
                {
                    type: 'user',
                    id: 'lena',
                    name: 'Lena Hart',
                    detail: 'lena@example.com',
                    username: 'l-hart',
                },
                { type: 'agent', id: 'agent-1', name: 'Writer', detail: null },
            ],
        });
        addTaskPersonAction.mockResolvedValue({ ok: true });

        await click(screen.getByRole('button', { name: 'Add an approver' }));
        const dialog = within(screen.getByRole('dialog'));
        expect(listPeopleToAddAction).toHaveBeenCalledWith('org-1');
        expect(dialog.queryByText('Marie')).not.toBeInTheDocument();
        for (const typed of ['LENA@', 'lena hart', 'l-hart']) {
            fireEvent.change(dialog.getByRole('searchbox'), { target: { value: typed } });
            expect(dialog.getByText('Lena Hart')).toBeInTheDocument();
            expect(dialog.queryByText('Writer')).not.toBeInTheDocument();
        }
        await click(dialog.getByRole('button', { name: /Lena/ }));

        expect(addTaskPersonAction).toHaveBeenCalledWith('t-1', 'approvers', 'user', 'lena');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(refresh).toHaveBeenCalled();
    });

    it.each([
        [true, 'This Task waits for their approval before it can move to Done.'],
        [false, 'A person you add can open and move this Task, even when it is private.'],
    ])('says what an approver does when approval required is %s', async (required, hint) => {
        show({ meId: 'owner', canChange: true, approvalRequired: required });
        listPeopleToAddAction.mockResolvedValue({ ok: true, people: [] });

        await click(screen.getByRole('button', { name: 'Add an approver' }));

        const dialog = within(screen.getByRole('dialog'));
        expect(dialog.getByText(hint, { exact: false })).toBeInTheDocument();
        expect(dialog.getByText(/^An Agent can approve only/)).toBeInTheDocument();
    });

    it('lets the owner remove an entry', async () => {
        show({ meId: 'owner', canChange: true });
        removeTaskPersonAction.mockResolvedValue({ ok: true });

        await click(screen.getByRole('button', { name: 'Remove Omar' }));

        expect(removeTaskPersonAction).toHaveBeenCalledWith('t-1', 'reviewers', 'row-2');
    });

    it('offers to read the list again when it did not load', async () => {
        show({ people: null });

        await click(screen.getByRole('button', { name: 'Try again' }));

        expect(refresh).toHaveBeenCalled();
    });
});
