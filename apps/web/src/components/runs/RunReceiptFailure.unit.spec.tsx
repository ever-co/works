import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { toast } from 'sonner';
import type { RunReceiptFailure } from '@ever-works/contracts';
import type { AgentTimeLimit } from '@/components/agents/agent-time-limit.shared';
import messages from '../../../messages/en.json';
import { RunFailureReason, RunTimeLimitActions } from './RunReceiptFailure';

const getAgentTimeLimitAction = vi.fn();
const raiseAgentTimeLimitAction = vi.fn();
vi.mock('@/app/actions/agents', () => ({
    getAgentTimeLimitAction: (...args: unknown[]) => getAgentTimeLimitAction(...args),
    raiseAgentTimeLimitAction: (...args: unknown[]) => raiseAgentTimeLimitAction(...args),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

const AGENT = '0b7e7c1e-6f6a-4c55-9a4c-1f2b3c4d5e6f';
const ROW = { agentId: AGENT, agentName: 'Research', taskId: 'task-1' };
const TIMED_OUT: RunReceiptFailure = {
    code: 'timeout',
    effectiveTimeoutSeconds: 3600,
    timeoutSource: 'default',
    defaultTimeoutSeconds: 3600,
};
const LIMIT: AgentTimeLimit = {
    ownSeconds: null,
    defaults: { scheduledSeconds: 1800, taskSeconds: 3600 },
    canEdit: true,
};

function show(ui: React.ReactElement) {
    return render(
        <NextIntlClientProvider locale="en" messages={messages}>
            {ui}
        </NextIntlClientProvider>,
    );
}

async function showActions(limit: AgentTimeLimit | null, row = ROW) {
    getAgentTimeLimitAction.mockResolvedValue(limit);
    show(<RunTimeLimitActions row={row} failure={TIMED_OUT} />);
    await waitFor(() => expect(screen.queryByTestId('run-time-limit-loading')).toBeNull());
}

describe('RunFailureReason', () => {
    it('names the time limit the run had and where it came from', () => {
        const { unmount } = show(<RunFailureReason failure={TIMED_OUT} />);
        expect(screen.getByText('This run hit its time limit.')).toBeDefined();
        expect(screen.getByText(/60 minutes, the default for Agents/)).toBeDefined();
        unmount();

        const own = {
            ...TIMED_OUT,
            effectiveTimeoutSeconds: 7200,
            timeoutSource: 'agent' as const,
        };
        show(<RunFailureReason failure={own} />);
        expect(screen.getByText('Its limit was 2 hours, set on this Agent.')).toBeDefined();
    });

    it('says another reason in words, without a time limit', () => {
        show(<RunFailureReason failure={{ ...TIMED_OUT, code: 'budget-stop' }} />);

        expect(screen.getByText(/The Agent's budget was used up/)).toBeDefined();
        expect(screen.queryByText(/60 minutes/)).toBeNull();
    });

    it('shows nothing for a reason this page does not know yet', () => {
        const newer = { ...TIMED_OUT, code: 'moon-phase' } as unknown as RunReceiptFailure;
        show(<RunFailureReason failure={newer} />);

        expect(screen.queryByTestId('run-receipt-reason')).toBeNull();
    });
});

describe('RunTimeLimitActions', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('asks first, then gives the Agent more time', async () => {
        raiseAgentTimeLimitAction.mockResolvedValue({ status: 'raised', seconds: 7200 });
        await showActions(LIMIT);

        await userEvent.click(screen.getByRole('button', { name: 'Raise the time limit' }));
        expect(await screen.findByText('Raise the time limit for Research?')).toBeDefined();
        expect(screen.getByTestId('raise-time-limit-now').textContent).toBe('60 minutes (default)');
        expect(raiseAgentTimeLimitAction).not.toHaveBeenCalled();

        await userEvent.click(screen.getByRole('button', { name: 'Raise to 2 hours' }));

        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith('Research can now run for up to 2 hours.'),
        );
        expect(raiseAgentTimeLimitAction).toHaveBeenCalledWith(AGENT, 'task', 7200);
        expect(screen.getByTestId('run-time-limit-now').textContent).toContain('now 2 hours');
    });

    it('starts from the limit of scheduled runs for a run without a Task', async () => {
        await showActions(LIMIT, { ...ROW, taskId: null as unknown as string });

        await userEvent.click(screen.getByRole('button', { name: 'Raise the time limit' }));

        expect(await screen.findByRole('button', { name: 'Raise to 60 minutes' })).toBeDefined();
    });

    it('says so when somebody raised it in the meantime', async () => {
        raiseAgentTimeLimitAction.mockResolvedValue({ status: 'unchanged', seconds: 14_400 });
        await showActions(LIMIT);

        await userEvent.click(screen.getByRole('button', { name: 'Raise the time limit' }));
        await userEvent.click(await screen.findByRole('button', { name: 'Raise to 2 hours' }));

        await waitFor(() =>
            expect(toast.info).toHaveBeenCalledWith(
                'The time limit of Research is already 4 hours. Nothing was changed.',
            ),
        );
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('keeps the question open when it could not be saved', async () => {
        raiseAgentTimeLimitAction.mockResolvedValue({ status: 'failed' });
        await showActions(LIMIT);

        await userEvent.click(screen.getByRole('button', { name: 'Raise the time limit' }));
        await userEvent.click(await screen.findByRole('button', { name: 'Raise to 2 hours' }));

        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith(
                'The time limit could not be saved. Try again.',
            ),
        );
        expect(screen.getByRole('button', { name: 'Raise to 2 hours' })).toBeDefined();
    });

    it('offers to split the work at the longest limit', async () => {
        await showActions({ ...LIMIT, ownSeconds: 14_400 });

        expect(screen.queryByTestId('run-time-limit-raise')).toBeNull();
        expect(screen.getByTestId('run-time-limit-maximum').textContent).toContain('4 hours');
    });

    it('disables the button for a person who may not edit the Agent, and says why', async () => {
        await showActions({ ...LIMIT, canEdit: false });

        const button = screen.getByTestId('run-time-limit-raise') as HTMLButtonElement;
        expect(button.disabled).toBe(true);
        expect(
            screen.getByText("You need permission to change this Agent's settings."),
        ).toBeDefined();
        const link = screen.getByRole('link', { name: 'Open the Agent' });
        expect(link.getAttribute('href')).toBe(`/agents/${AGENT}`);
    });

    it('points to the settings when the current limit cannot be read', async () => {
        await showActions(null);

        expect(screen.getByText(/could not be loaded/)).toBeDefined();
        expect(screen.queryByTestId('run-time-limit-raise')).toBeNull();
        const link = screen.getByRole('link', { name: 'Open the Agent' });
        expect(link.getAttribute('href')).toBe(`/agents/${AGENT}/settings`);
    });
});
