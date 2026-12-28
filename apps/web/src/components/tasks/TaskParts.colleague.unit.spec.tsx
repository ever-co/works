import React, { type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { Task, TaskAttachmentRow, TaskSubtaskRow } from '@/lib/api/tasks';
import messages from '../../../messages/en.json';

/**
 * The parts of a Task on the screen of Ana, who may read Ben's Task: she gets their content, a
 * refused part says who sees it, and no control is offered that only the owner can use.
 */

const { getCost, getDelivery, getDiff, listAgents } = vi.hoisted(() => ({
    getCost: vi.fn(),
    getDelivery: vi.fn(),
    getDiff: vi.fn(),
    listAgents: vi.fn(),
}));

vi.mock('@/app/actions/tasks', () => ({
    getTaskCostAction: getCost,
    getTaskDeliveryAction: getDelivery,
    getTaskDiffAction: getDiff,
}));
vi.mock('@/app/actions/agents', () => ({ listAgentOptionsAction: listAgents }));
vi.mock('@/app/actions/dashboard/app-changes', () => ({ getWorkCostAction: vi.fn() }));
vi.mock('@/app/actions/dashboard/app-runtime', () => ({ requestAppDeployAction: vi.fn() }));
vi.mock('@/lib/hooks/use-workspace-scope', () => ({ useWorkspaceScope: () => null }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) =>
        React.createElement('a', { href, ...rest }, children),
    useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

import { TaskAttachmentsSection } from './TaskAttachmentsSection';
import { TaskChecksSection } from './TaskChecksSection';
import { TaskCostSection } from './TaskCostSection';
import { TaskDeliverySection } from './TaskDeliverySection';
import { TaskDiffSheet } from './TaskDiffSheet';
import { TaskSubtasksSection } from './TaskSubtasksSection';

const copy = messages.dashboard.tasksPage;
const REFUSED = { ok: false, code: 'TASK_PART_NEEDS_WORK', statusCode: 403 };

function show(ui: ReactElement) {
    return render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            {ui}
        </NextIntlClientProvider>,
    );
}

function file(overrides: Partial<TaskAttachmentRow>): TaskAttachmentRow {
    return {
        id: 'file-1',
        taskId: 'task-1',
        uploadId: 'upload-1',
        filename: 'brief.pdf',
        createdAt: '2026-10-29T10:00:00.000Z',
        ...overrides,
    };
}

describe('the parts of a Task for a colleague', () => {
    beforeEach(() => vi.clearAllMocks());
    afterEach(cleanup);

    it('lists the sub-tasks with the names of their Agents, without the field to add one', () => {
        const row = {
            id: 'child-1',
            title: 'Publish the prices',
            status: 'done',
            agentAssigneeIds: ['agent-1'],
            agentAssigneeNames: { 'agent-1': 'Writer' },
        } as unknown as TaskSubtaskRow;
        show(
            <TaskSubtasksSection
                task={{ id: 'task-1' } as Task}
                initial={[row]}
                initialMeta={{ total: 1, doneCount: 1 }}
                canAdd={false}
            />,
        );

        expect(screen.getByText('Publish the prices')).toBeTruthy();
        expect(screen.getByTestId('task-subtask-agent-chip').textContent).toBe('Writer');
        expect(listAgents).not.toHaveBeenCalled();
        expect(screen.queryByTestId('task-subtask-input')).toBeNull();
    });

    it('opens the files for a member of the Work, without the controls to change them', () => {
        show(
            <TaskAttachmentsSection
                taskId="task-1"
                workId="work-1"
                initial={[file({ canOpen: true })]}
                canChange={false}
            />,
        );

        const link = screen.getByRole('link');
        expect(link.getAttribute('href')).toContain('/api/works/work-1/kb/uploads/upload-1');
        expect(screen.queryByTestId('task-attachments-input')).toBeNull();
        expect(screen.queryByTestId('task-attachments-detach-file-1')).toBeNull();
        expect(screen.queryByTestId('task-attachment-role-initial')).toBeNull();
        expect(screen.queryByTestId('task-attachments-note')).toBeNull();
    });

    it('names a file that only the members of the Work can open, and says so', () => {
        show(
            <TaskAttachmentsSection
                taskId="task-1"
                workId="work-1"
                initial={[file({ canOpen: false })]}
                canChange={false}
            />,
        );

        expect(screen.getByText('brief.pdf')).toBeTruthy();
        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.getByTestId('task-attachments-note').textContent).toBe(
            copy.partAccess.fileNames,
        );
    });

    it('says that there is no file, instead of offering to drop one', () => {
        show(
            <TaskAttachmentsSection
                taskId="task-1"
                workId="work-1"
                initial={[]}
                canChange={false}
            />,
        );
        expect(screen.getByTestId('task-attachments-note').textContent).toBe(
            copy.partAccess.noFiles,
        );
    });

    it('has no cost section for a reader who is not in the Work', async () => {
        getCost.mockResolvedValue(REFUSED);
        show(<TaskCostSection taskId="task-1" isOwner={false} />);

        await waitFor(() => expect(getCost).toHaveBeenCalled());
        expect(screen.queryByTestId('task-cost-section')).toBeNull();
        expect(screen.queryByText(copy.cost.unavailable)).toBeNull();
    });

    it('shows a member of the Work the cost, without the receipts of the owner', async () => {
        const run = {
            runId: 'run-aaaaaaaa-1',
            costCents: 120,
            receiptUrl: '/agents/sessions/run-aaaaaaaa-1',
            status: 'completed',
            startedAt: null,
        };
        const cost = { runs: [run], builds: [], totalCents: 120, currency: 'usd' };
        getCost.mockResolvedValue({ ok: true, cost });
        show(<TaskCostSection taskId="task-1" isOwner={false} />);

        expect((await screen.findByTestId('task-cost-run-amount')).textContent).toBe('$1.20');
        expect(screen.queryByText(copy.cost.receipt)).toBeNull();
    });

    it('says who sees where a change stands, and does not ask again', async () => {
        getDelivery.mockResolvedValue(REFUSED);
        show(<TaskDeliverySection taskId="task-1" workId="work-1" canAct={false} />);

        const refusal = await screen.findByTestId('task-delivery-refused');
        expect(refusal.textContent).toBe(copy.partAccess.delivery);
        expect(screen.queryByTestId('task-delivery-unavailable')).toBeNull();
        expect(getDelivery).toHaveBeenCalledTimes(1);
    });

    it('shows a failed change without the buttons of the owner', () => {
        const view = {
            taskId: 'task-1',
            state: 'build_failed' as const,
            mergeCommitSha: null,
            pullRequest: { number: 42, url: '', base: 'main', mergedAt: null },
            build: null,
            deployment: null,
            liveUrl: null,
            liveWithWarnings: false,
            carriedByLaterChange: false,
            followUps: [],
            history: [],
        };
        const initial = { view, retryEscalationId: null };
        show(
            <TaskDeliverySection
                taskId="task-1"
                workId="work-1"
                initial={initial}
                canAct={false}
            />,
        );

        expect(screen.getByTestId('task-delivery-row-merged')).toBeTruthy();
        expect(screen.queryByTestId('task-delivery-create-fix-task')).toBeNull();
        expect(screen.queryByTestId('task-delivery-close')).toBeNull();
    });

    it('says who sees the code changes', async () => {
        getDiff.mockResolvedValue({ ok: false, code: 'NEEDS_WORK' });
        show(<TaskDiffSheet taskId="task-1" open onClose={vi.fn()} />);

        expect(await screen.findByText(copy.partAccess.changes)).toBeTruthy();
    });

    it('says which account opens the code changes', async () => {
        getDiff.mockResolvedValue({ ok: false, code: 'REPOSITORY_CLOSED' });
        show(<TaskDiffSheet taskId="task-1" open onClose={vi.fn()} />);

        expect(await screen.findByText(copy.partAccess.repository)).toBeTruthy();
    });

    it('lists the checks without claiming that they never ran', () => {
        const check = { id: 'tests', name: 'Tests', kind: 'command', command: 'pnpm test' };
        const task = { id: 'task-1', acceptanceChecks: [check] } as unknown as Task;
        show(<TaskChecksSection task={task} initialGateRun={null} isOwner={false} />);

        expect(screen.getByText('Tests')).toBeTruthy();
        expect(screen.queryByText(copy.checks.notRun)).toBeNull();
        expect(screen.queryByTestId('task-checks-edit')).toBeNull();
    });
});
