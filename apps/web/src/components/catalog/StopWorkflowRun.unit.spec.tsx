import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowGraph } from '@ever-works/contracts';
import type { WorkflowRunDetail } from '@/lib/api/workflows.shared';
import messages from '../../../messages/en.json';
import type { CatalogWorkflowCard } from './catalog-data';

const { refresh, stopWorkflowRunAction } = vi.hoisted(() => ({
    refresh: vi.fn(),
    stopWorkflowRunAction: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({
        href,
        children,
        ...rest
    }: { href: string; children: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    useRouter: () => ({ refresh, push: vi.fn() }),
}));

vi.mock('@/app/actions/workflows', () => ({
    runWorkflowAction: vi.fn(),
    reactivateWorkflowAction: vi.fn(),
    stopWorkflowRunAction,
}));

import { WorkflowList } from './WorkflowList';
import { WorkflowRunTrace } from './WorkflowRunTrace';

const text = messages.dashboard.catalogPage.workflows.stop;

const graph: WorkflowGraph = {
    id: 'g-1',
    entryNodeId: 'n1',
    nodes: Array.from({ length: 12 }, (_, index) => ({ id: `n${index + 1}`, kind: 'noop' })),
    edges: [],
};

const card: CatalogWorkflowCard = {
    id: 'wf-1',
    name: 'Weekly digest',
    description: '',
    status: 'active',
    nodeCount: 12,
    runCount: 1,
    lastRunAt: null,
    activeRun: { id: 'run-1', status: 'running', stepCount: 3 },
};

function runOf(over: Partial<WorkflowRunDetail>): WorkflowRunDetail {
    return {
        id: 'run-1',
        workflowId: 'wf-1',
        status: 'running',
        stepCount: 3,
        createdAt: '2026-12-01T09:00:00.000Z',
        ...over,
    };
}

function show(children: ReactNode) {
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            {children}
        </NextIntlClientProvider>,
    );
}

const stopButton = (name: string) => screen.getByRole('button', { name: `Stop ${name}` });

beforeEach(() => {
    refresh.mockClear();
    stopWorkflowRunAction.mockReset();
});

describe('stopping a workflow run', () => {
    it('stops the run from the list and says how far it came', async () => {
        stopWorkflowRunAction.mockResolvedValue({ success: true, stepCount: 3 });
        show(<WorkflowList workflows={[card]} />);

        fireEvent.click(stopButton('Weekly digest'));

        expect(await screen.findByText('Stopped after step 3 of 12')).toBeInTheDocument();
        expect(stopWorkflowRunAction).toHaveBeenCalledWith('wf-1', 'run-1');
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('offers no Stop when nothing waits or runs', () => {
        show(<WorkflowList workflows={[{ ...card, activeRun: null }]} />);
        expect(screen.queryByTestId('workflow-run-stop')).toBeNull();
    });

    it('says that the run had already ended', async () => {
        stopWorkflowRunAction.mockResolvedValue({ success: false, problem: 'ended', error: 'x' });
        show(<WorkflowRunTrace run={runOf({ id: 'abcdefgh-1' })} graph={graph} />);

        fireEvent.click(stopButton('Run abcdefgh'));

        expect(await screen.findByRole('alert')).toHaveTextContent(text.ended);
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('keeps the page and the reason when the API could not stop the run', async () => {
        stopWorkflowRunAction.mockResolvedValue({
            success: false,
            problem: 'failed',
            error: 'Service unavailable',
        });
        show(<WorkflowList workflows={[card]} />);

        fireEvent.click(stopButton('Weekly digest'));

        const feedback = await screen.findByTestId('workflow-row-feedback');
        expect(feedback).toHaveTextContent('Reason: Service unavailable');
        expect(refresh).not.toHaveBeenCalled();
        expect(stopButton('Weekly digest')).toBeEnabled();
    });

    it('keeps the page when the browser gets no answer', async () => {
        stopWorkflowRunAction.mockRejectedValue(new TypeError('Failed to fetch'));
        show(<WorkflowRunTrace run={runOf({ status: 'queued' })} graph={graph} />);

        fireEvent.click(stopButton('Run run-1'));

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent(messages.api.errors.noAnswerToChange);
        expect(refresh).not.toHaveBeenCalled();
        expect(stopButton('Run run-1')).toBeEnabled();
    });

    it.each([
        [3, 'Stopped after step 3 of 12'],
        [0, text.beforeFirst],
        [30, 'Stopped after step 30'],
    ])('a stopped run with %i steps says how far it came', (stepCount, expected) => {
        show(<WorkflowRunTrace run={runOf({ status: 'cancelled', stepCount })} graph={graph} />);

        expect(screen.getByTestId('workflow-run-stopped')).toHaveTextContent(expected);
        expect(screen.queryByTestId('workflow-run-stop')).toBeNull();
    });
});
