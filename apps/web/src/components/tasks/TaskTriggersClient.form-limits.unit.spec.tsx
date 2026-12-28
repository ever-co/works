import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('next-intl', () => ({
    useLocale: () => 'de',
    useTranslations: () => (key: string, vars?: Record<string, unknown>) =>
        vars ? `${key}:${JSON.stringify(vars)}` : key,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    Link: ({ children }: { children?: ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/components/ui/dialog', () => ({
    Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
        open ? <div role="dialog">{children}</div> : null,
    DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DialogDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
    DialogFooter: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const createInboundTriggerAction = vi.fn();
const pauseInboundTriggerAction = vi.fn();
vi.mock('@/app/actions/dashboard/inbound-triggers', () => ({
    createGithubForMeTriggerAction: vi.fn(),
    createInboundTriggerAction: (...args: unknown[]) => createInboundTriggerAction(...args),
    fireNowInboundTriggerAction: vi.fn(),
    updateInboundTriggerAction: vi.fn(),
    pauseInboundTriggerAction: (...args: unknown[]) => pauseInboundTriggerAction(...args),
    resumeInboundTriggerAction: vi.fn(),
    deleteInboundTriggerAction: vi.fn(),
    rotateInboundTriggerSecretAction: vi.fn(),
    testFireInboundTriggerAction: vi.fn(),
}));

import { toast } from 'sonner';
import { TaskTriggersClient } from './TaskTriggersClient';

function openCreateForm() {
    render(<TaskTriggersClient initialTriggers={[]} agents={[]} apiBaseUrl="https://api.test" />);
    fireEvent.click(screen.getByTestId('task-triggers-new'));
    fireEvent.change(screen.getByTestId('task-trigger-form-name'), {
        target: { value: 'Deploys' },
    });
}

const submit = () => screen.getByTestId('task-trigger-form-submit') as HTMLButtonElement;

/**
 * `CreateInboundTriggerDto` refuses a variable key outside [A-Za-z0-9_-] and a
 * replay window under 10 s; the form sent both and showed the API's raw 400.
 */
describe('TaskTriggersClient — the form checks what the API refuses', () => {
    beforeEach(() => {
        createInboundTriggerAction.mockReset();
        createInboundTriggerAction.mockResolvedValue({ success: false, error: 'raw 400' });
    });

    it('can be submitted with valid variables and the default replay window', () => {
        openCreateForm();
        fireEvent.change(screen.getByTestId('task-trigger-form-variables'), {
            target: { value: 'repo*\nbranch_name | Branch' },
        });

        expect(screen.queryByTestId('task-trigger-form-variables-error')).toBeNull();
        expect(screen.queryByTestId('task-trigger-form-replay-window-error')).toBeNull();
        expect(submit().disabled).toBe(false);
    });

    it('names a variable key with a dot or a space, and sends nothing', () => {
        openCreateForm();
        fireEvent.change(screen.getByTestId('task-trigger-form-variables'), {
            target: { value: 'repo.name*\npull request' },
        });

        expect(screen.getByTestId('task-trigger-form-variables-error').textContent).toBe(
            `form.variablesInvalidKey:${JSON.stringify({ reason: 'variablesInvalidKey', keys: 'repo.name, pull request' })}`,
        );
        expect(submit().disabled).toBe(true);
        fireEvent.click(submit());
        expect(createInboundTriggerAction).not.toHaveBeenCalled();
    });

    it('says the replay window must be 10 s or more, and sends nothing', () => {
        openCreateForm();
        fireEvent.change(screen.getByTestId('task-trigger-form-replay-window'), {
            target: { value: '5' },
        });

        expect(screen.getByTestId('task-trigger-form-replay-window-error').textContent).toBe(
            `form.replayWindowInvalid:${JSON.stringify({ min: 10, max: 86400 })}`,
        );
        expect(submit().disabled).toBe(true);
        fireEvent.click(submit());
        expect(createInboundTriggerAction).not.toHaveBeenCalled();
    });

    it.each(['', '1,5'])(
        'leaves a replay window of "%s" in the field, and sends nothing',
        (typed) => {
            openCreateForm();
            const field = screen.getByTestId('task-trigger-form-replay-window');
            fireEvent.change(field, { target: { value: typed } });
            fireEvent.blur(field);

            expect(field).toHaveDisplayValue(typed);
            expect(screen.getByTestId('task-trigger-form-replay-window-error')).toBeInTheDocument();
            expect(submit()).toBeDisabled();
        },
    );

    it('sends a replay window of 1.200 seconds as 1200', async () => {
        openCreateForm();
        fireEvent.change(screen.getByTestId('task-trigger-form-replay-window'), {
            target: { value: '1.200' },
        });
        fireEvent.click(submit());

        await waitFor(() =>
            expect(createInboundTriggerAction).toHaveBeenCalledWith(
                expect.objectContaining({ replayWindowSec: 1200 }),
            ),
        );
    });
});

describe('TaskTriggersClient: a trigger created switched off', () => {
    it('says so when the trigger could not be switched off', async () => {
        const trigger = { id: 't1', name: 'Deploys', sourceType: 'schedule', status: 'active' };
        createInboundTriggerAction.mockResolvedValue({ success: true, data: { trigger } });
        pauseInboundTriggerAction.mockRejectedValue(new TypeError('Failed to fetch'));
        openCreateForm();
        fireEvent.click(screen.getByTestId('task-trigger-form-enabled'));
        fireEvent.click(submit());

        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith('toast.toggleFailed', {
                description: 'noAnswer',
            }),
        );
        expect(toast.success).toHaveBeenCalledWith('toast.created');
    });
});

describe('TaskTriggersClient: the head on a narrow screen', () => {
    it('lets the buttons move under the text instead of past the edge', () => {
        render(
            <TaskTriggersClient initialTriggers={[]} agents={[]} apiBaseUrl="https://api.test" />,
        );
        const buttons = screen.getByTestId('task-triggers-new').parentElement;
        expect(buttons).toHaveClass('flex-wrap');
        expect(buttons?.parentElement).toHaveClass('flex-wrap');
    });
});

describe('TaskTriggersClient without a Trigger', () => {
    it('keeps the text off the border of its box', () => {
        render(
            <TaskTriggersClient initialTriggers={[]} agents={[]} apiBaseUrl="https://api.test" />,
        );

        expect(screen.getByText('empty')).toHaveClass('border-dashed', 'px-4');
    });
});
