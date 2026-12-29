import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendTaskBackAction = vi.fn();
const refresh = vi.fn();
vi.mock('@/app/actions/tasks', () => ({
    sendTaskBackAction: (...args: unknown[]) => sendTaskBackAction(...args),
}));
vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: { reason?: string }) =>
        [key, values?.reason].filter(Boolean).join(': '),
}));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ refresh }),
    Link: ({ children }: { children: unknown }) => children,
}));

import { TaskSendBackButton } from './TaskSendBackButton';

const FEEDBACK = 'The introduction is too long.';
const run = { taskId: 't-1', agentId: 'a-1', runId: 'r-1', dispatched: true, parked: false };

const feedbackField = () => screen.getByTestId('task-send-back-feedback');
const outcome = () => screen.getByTestId('task-send-back-outcome');

function openWith(text: string) {
    fireEvent.click(screen.getByTestId('task-send-back-button'));
    fireEvent.change(feedbackField(), { target: { value: text } });
}

async function send() {
    await act(async () => {
        fireEvent.click(screen.getByTestId('task-send-back-confirm'));
    });
}

describe('TaskSendBackButton', () => {
    beforeEach(() => {
        sendTaskBackAction.mockReset();
        refresh.mockReset();
        render(<TaskSendBackButton taskId="t-1" />);
    });

    it('sends the feedback, starts the Agent again and says so', async () => {
        sendTaskBackAction.mockResolvedValue({ ok: true, run: { taskId: 't-1', ok: true, run } });
        openWith(`  ${FEEDBACK} `);
        await send();

        expect(sendTaskBackAction).toHaveBeenCalledWith('t-1', {
            feedback: FEEDBACK,
            runNow: true,
        });
        expect(outcome()).toHaveTextContent('sentRunning');
        expect(screen.queryByTestId('task-send-back-feedback')).toBeNull();
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('keeps the feedback for the next run when nothing is to start now', async () => {
        sendTaskBackAction.mockResolvedValue({ ok: true, run: null });
        openWith(FEEDBACK);
        fireEvent.click(screen.getByRole('checkbox', { name: 'runNow' }));
        await send();

        expect(sendTaskBackAction).toHaveBeenCalledWith('t-1', {
            feedback: FEEDBACK,
            runNow: false,
        });
        expect(outcome()).toHaveTextContent('sentSaved');
    });

    it('says why the Agent did not start', async () => {
        const error = { code: 'RUN_NO_AGENT', message: 'No agent.' };
        sendTaskBackAction.mockResolvedValue({
            ok: true,
            run: { taskId: 't-1', ok: false, error },
        });
        openWith(FEEDBACK);
        await send();
        expect(screen.getByRole('alert')).toHaveTextContent('sentNotStarted: noAgentAssigned');
    });

    it.each([
        ['waits for a free place', 'concurrency-limit', 'sentQueued'],
        ['has no credits', 'insufficient-credits', 'sentNotStarted: creditsToast'],
    ])('says what a run does that %s', async (_why, queuedReason, sentence) => {
        const held = { ...run, dispatched: false, parked: true, queuedReason };
        sendTaskBackAction.mockResolvedValue({
            ok: true,
            run: { taskId: 't-1', ok: true, run: held },
        });
        openWith(FEEDBACK);
        await send();
        expect(outcome()).toHaveTextContent(sentence);
    });

    it('never reads a run the platform refused as started', async () => {
        const refused = { ...run, runId: null, dispatched: false, error: 'switch_off: Paused.' };
        sendTaskBackAction.mockResolvedValue({
            ok: true,
            run: { taskId: 't-1', ok: true, run: refused },
        });
        openWith(FEEDBACK);
        await send();
        expect(outcome()).toHaveTextContent('sentNotStarted: refusals.appChangesPaused');
    });

    it.each([
        ['a reason that says so itself', 'agent-not-found: Gone.', 'refusals.agentNotFound'],
        ['no reason at all', '', 'refusedFallback'],
    ])('says only once that nothing started, with %s', async (_what, error, reason) => {
        const refused = { ...run, runId: null, dispatched: false, error };
        sendTaskBackAction.mockResolvedValue({
            ok: true,
            run: { taskId: 't-1', ok: true, run: refused },
        });
        openWith(FEEDBACK);
        await send();
        expect(outcome()).toHaveTextContent(`sentWithReason: ${reason}`);
    });

    it("still says that nothing started when it only has the API's own words", async () => {
        const refused = { ...run, runId: null, dispatched: false, error: 'new_code: Not today.' };
        sendTaskBackAction.mockResolvedValue({
            ok: true,
            run: { taskId: 't-1', ok: true, run: refused },
        });
        openWith(FEEDBACK);
        await send();
        expect(outcome()).toHaveTextContent('sentNotStarted: Not today.');
    });

    it("shows the API's reason and keeps the typed feedback when it refuses", async () => {
        sendTaskBackAction.mockResolvedValue({ ok: false, message: 'Task t-1 not found.' });
        openWith(FEEDBACK);
        await send();

        expect(screen.getByRole('alert')).toHaveTextContent('Task t-1 not found.');
        expect(feedbackField()).toHaveValue(FEEDBACK);

        fireEvent.click(screen.getByRole('button', { name: 'cancel' }));
        fireEvent.click(screen.getByTestId('task-send-back-button'));
        expect(feedbackField()).toHaveValue(FEEDBACK);
    });

    it('does not send without feedback and warns when a run would not read all of it', () => {
        openWith('   ');
        expect(screen.getByTestId('task-send-back-confirm')).toBeDisabled();
        fireEvent.change(feedbackField(), { target: { value: 'x'.repeat(5000) } });
        expect(screen.getByText('tooLong')).toBeInTheDocument();
        expect(screen.getByTestId('task-send-back-confirm')).toBeEnabled();
    });
});
