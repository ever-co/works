import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TaskAcceptanceCheck } from '@ever-works/contracts';
import type { EditedAcceptanceCheck } from '@/lib/tasks/acceptance-checks-for-save.shared';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';
import { hiddenServerError } from '@/lib/__tests__/hidden-server-error';

/**
 * Review of #3164 — the New Task form:
 *  - its Work picker offers only Works the caller OWNS (the Tasks API files a Task on no other);
 *  - more acceptance checks than the API takes (`ArrayMaxSize(20)`) or a command over its
 *    `MaxLength(2000)` is named before the create, instead of ending in the generic 400.
 */

const { editor, workSelectProps, push } = vi.hoisted(() => ({
    // What the stubbed checks editor hands the form when its "fill" button is clicked.
    editor: { rows: [] as EditedAcceptanceCheck[] },
    workSelectProps: vi.fn(),
    push: vi.fn(),
}));

vi.mock('next-intl', () => ({
    useLocale: () => 'de',
    useTranslations: () => (key: string, vars?: Record<string, unknown>) =>
        vars ? `${key}:${JSON.stringify(vars)}` : key,
}));
vi.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push, back: vi.fn(), refresh: vi.fn() }),
    // `@/components/ui/button` re-wraps `Link` from the same module.
    Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/lib/api/agent-templates', () => ({ listAstTemplates: vi.fn(async () => []) }));
vi.mock('@/app/actions/task-templates', () => ({
    instantiateTaskTemplateAction: vi.fn(),
    listTaskTemplatesAction: vi.fn(async () => []),
}));
vi.mock('@/components/ui/select', () => ({
    Select: ({
        value,
        children,
        onValueChange,
        ...rest
    }: {
        value: string;
        children: React.ReactNode;
        onValueChange: (v: string) => void;
    } & Record<string, unknown>) => (
        <select
            data-testid={rest['data-testid'] as string | undefined}
            value={value}
            onChange={(e) => onValueChange(e.currentTarget.value)}
        >
            {children}
        </select>
    ),
}));
vi.mock('./WorkSelect', () => ({
    WorkSelect: (props: { testId?: string; ownedOnly?: boolean }) => {
        workSelectProps(props);
        return <div data-testid={props.testId} />;
    },
}));
vi.mock('./TaskExtraReposPicker', () => ({ TaskExtraReposPicker: () => null }));
vi.mock('./ChecksEditor', () => ({
    ChecksEditor: ({ onChange }: { onChange: (rows: EditedAcceptanceCheck[]) => void }) => (
        <button type="button" data-testid="editor-fill" onClick={() => onChange(editor.rows)}>
            fill
        </button>
    ),
}));

import { NewTaskForm } from './NewTaskForm';

const row = (i: number, overrides: Partial<TaskAcceptanceCheck> = {}): TaskAcceptanceCheck => ({
    id: `check-${i}`,
    name: `Check ${i}`,
    kind: 'test',
    command: 'pnpm test',
    required: true,
    ...overrides,
});

const createTask = vi.fn();

beforeEach(() => {
    vi.clearAllMocks();
    createTask.mockResolvedValue({ id: 't-new' });
});

function createWithChecks(rows: EditedAcceptanceCheck[]) {
    editor.rows = rows;
    render(<NewTaskForm createTask={createTask} />);
    fireEvent.change(screen.getByPlaceholderText('namePlaceholder'), {
        target: { value: 'Ship the release' },
    });
    fireEvent.click(screen.getByTestId('new-task-checks-toggle'));
    fireEvent.click(screen.getByTestId('editor-fill'));
    fireEvent.click(screen.getByRole('button', { name: 'create' }));
}

describe('NewTaskForm — the Work picker', () => {
    it('offers only the Works the caller owns', () => {
        render(<NewTaskForm createTask={createTask} />);
        expect(workSelectProps).toHaveBeenLastCalledWith(
            expect.objectContaining({ testId: 'new-task-work', ownedOnly: true }),
        );
    });
});

describe('NewTaskForm — acceptance-check limits', () => {
    it('refuses a 21st check with the reason, and creates nothing', async () => {
        createWithChecks(Array.from({ length: 21 }, (_, i) => row(i)));
        const alert = await screen.findByRole('alert');
        expect(alert.textContent).toMatch(/^tooManyChecks:/);
        expect(alert.textContent).toContain('"count":21');
        expect(createTask).not.toHaveBeenCalled();
    });

    it('names the check whose command is over 2000 characters, and creates nothing', async () => {
        createWithChecks([row(1), row(2, { name: 'E2E', command: 'x'.repeat(2001) })]);
        const alert = await screen.findByRole('alert');
        expect(alert.textContent).toMatch(/^commandTooLong:/);
        expect(alert.textContent).toContain('"name":"E2E"');
        expect(createTask).not.toHaveBeenCalled();
    });

    it('creates the Task with 20 checks at the limit', async () => {
        createWithChecks(
            Array.from({ length: 20 }, (_, i) => row(i, { command: 'y'.repeat(2000) })),
        );
        await waitFor(() => expect(createTask).toHaveBeenCalledTimes(1));
        expect(createTask.mock.calls[0]![0].acceptanceChecks).toHaveLength(20);
        expect(push).toHaveBeenCalled();
        expect(screen.queryByRole('alert')).toBeNull();
    });
});

describe('NewTaskForm — the timeout of a check', () => {
    it('asks for a whole number instead of dropping "1,5", and creates nothing', async () => {
        createWithChecks([row(1), { ...row(2), timeoutSec: new UnreadableNumber('1,5') }]);
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('wholeNumbersNeeded:{"fields":"timeout"}');
        expect(createTask).not.toHaveBeenCalled();
    });
});

describe('NewTaskForm — the estimate', () => {
    function createWithEstimate(typed: string) {
        render(<NewTaskForm createTask={createTask} />);
        fireEvent.change(screen.getByPlaceholderText('namePlaceholder'), {
            target: { value: 'Ship the release' },
        });
        fireEvent.change(screen.getByTestId('new-task-estimate'), { target: { value: typed } });
        fireEvent.click(screen.getByRole('button', { name: 'create' }));
    }

    it.each([
        ['1.000', 1000],
        ['', undefined],
    ])('creates the Task for "%s" on a German page with %s', async (typed, estimateMinutes) => {
        createWithEstimate(typed);
        await waitFor(() => expect(createTask).toHaveBeenCalledTimes(1));
        expect(createTask.mock.calls[0]![0].estimateMinutes).toBe(estimateMinutes);
    });

    it('creates nothing for "1,5"', async () => {
        createWithEstimate('1,5');
        expect(await screen.findByRole('alert')).toHaveTextContent('errorEstimate');
        expect(createTask).not.toHaveBeenCalled();
    });
});

describe('NewTaskForm — a refused create', () => {
    it("shows the form's own text when a production build hides the reason", async () => {
        createTask.mockRejectedValueOnce(hiddenServerError());
        createWithChecks([row(1)]);
        const alert = await screen.findByRole('alert');
        expect(alert.textContent).toBe('createError');
        expect(push).not.toHaveBeenCalled();
    });

    it('shows a real reason as it is', async () => {
        createTask.mockRejectedValueOnce(new Error('Task title is too long'));
        createWithChecks([row(1)]);
        const alert = await screen.findByRole('alert');
        expect(alert.textContent).toBe('Task title is too long');
    });
});

describe('NewTaskForm: the planning fields', () => {
    it('gives each field the width a date needs, and wraps when there is no room', () => {
        render(<NewTaskForm createTask={createTask} />);
        const fields = screen.getByTestId('new-task-due').parentElement?.parentElement;
        expect(fields).toHaveClass('grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))]');
    });
});

describe('NewTaskForm: a double click', () => {
    it('creates one Task, and the button is on again after a refusal', async () => {
        let refuse = (_reason: Error) => {};
        createTask.mockReturnValueOnce(
            new Promise((_resolve, reject) => {
                refuse = reject;
            }),
        );
        createWithChecks([row(1)]);
        const button = screen.getByRole('button', { name: 'create' });
        await waitFor(() => expect(createTask).toHaveBeenCalledTimes(1));
        expect(button).toBeDisabled();

        fireEvent.click(button);
        expect(createTask).toHaveBeenCalledTimes(1);

        refuse(new Error('Task title is too long'));
        expect(await screen.findByRole('alert')).toHaveTextContent('Task title is too long');
        await waitFor(() => expect(button).toBeEnabled());
    });
});
