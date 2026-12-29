import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next-intl', () => ({
    useTranslations: (ns: string) => (key: string, values?: Record<string, unknown>) =>
        values ? `${ns}.${key}(${JSON.stringify(values)})` : `${ns}.${key}`,
}));

const push = vi.fn();
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push }),
    Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));

const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock('sonner', () => ({
    toast: {
        success: (...args: unknown[]) => toastSuccess(...args),
        error: (...args: unknown[]) => toastError(...args),
    },
}));

vi.mock('@/app/actions/dashboard/schedules', () => ({
    runScheduleNow: vi.fn(),
    pauseSchedule: vi.fn(),
    resumeSchedule: vi.fn(),
    duplicateSchedule: vi.fn(),
    reassignSchedule: vi.fn(),
}));

vi.mock('@/app/actions/agents', () => ({
    listAgentOptionsAction: vi.fn(async () => [
        { id: 'agent-2', name: 'Nora', slug: 'nora', status: 'active' },
    ]),
}));

vi.mock('@/components/ui/select', () => ({
    Select: ({
        value,
        onValueChange,
        children,
        'data-testid': testId,
    }: {
        value: string;
        onValueChange: (value: string) => void;
        children: React.ReactNode;
        'data-testid'?: string;
    }) => (
        <select
            data-testid={testId}
            value={value}
            onChange={(event) => onValueChange(event.target.value)}
        >
            {children}
        </select>
    ),
}));

import { ScheduleRowMenu, ownerEntryKey } from './ScheduleRowMenu';
import {
    duplicateSchedule,
    pauseSchedule,
    reassignSchedule,
    resumeSchedule,
    runScheduleNow,
} from '@/app/actions/dashboard/schedules';
import type { ScheduleControls, ScheduleEntry } from '@/lib/api/schedules';
import { lostConnection } from '@/lib/__tests__/lost-connection';

const T = 'dashboard.schedules';

function schedule(
    over: Partial<ScheduleEntry> = {},
    controls?: Partial<ScheduleControls>,
): ScheduleEntry {
    return {
        id: 'source_validation:work-1',
        sourceType: 'source_validation',
        ownerType: 'work',
        ownerId: 'work-1',
        ownerName: 'Docs link check',
        ownerLink: '/works/work-1',
        cadenceRaw: '30m',
        cadenceHuman: 'Every 30 minutes',
        nextRunAt: null,
        lastRunAt: null,
        lastRunStatus: null,
        status: 'active',
        enabled: true,
        controls: {
            runNow: false,
            pause: false,
            resume: false,
            edit: true,
            duplicate: false,
            reassign: false,
            pauseNeedsAcknowledgement: false,
            disabledReasons: {
                runNow: 'managedOnWork',
                pause: 'managedOnWork',
                resume: 'managedOnWork',
                duplicate: 'noAuthoredForm',
                reassign: 'noAuthoredForm',
            },
            ...controls,
        },
        ...over,
    };
}

async function openMenu(name: string) {
    fireEvent.click(
        screen.getByRole('button', { name: `${T}.actions.menuLabel({"name":"${name}"})` }),
    );
    await waitFor(() => expect(screen.getByTestId('schedule-control-runNow')).toBeTruthy());
}

describe('ScheduleRowMenu', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('duplicate and reassign', () => {
        const recurring = () =>
            schedule(
                {
                    id: 'recurring_task:task-1',
                    sourceType: 'recurring_task',
                    ownerType: 'task',
                    ownerId: 'task-1',
                    ownerName: 'Hourly price check',
                    ownerLink: '/tasks/task-1',
                    agentId: 'agent-1',
                    agentName: 'Max',
                },
                { duplicate: true, reassign: true, disabledReasons: {} },
            );

        it('copies the schedule and offers to open the copy', async () => {
            vi.mocked(duplicateSchedule).mockResolvedValue({
                ok: true,
                copy: {
                    id: 'recurring_task:task-2',
                    name: 'Hourly price check (copy)',
                    ownerLink: '/tasks/task-2',
                },
            });
            const onChanged = vi.fn();
            render(<ScheduleRowMenu schedule={recurring()} onChanged={onChanged} />);
            await openMenu('Hourly price check');
            fireEvent.click(screen.getByTestId('schedule-control-duplicate'));

            await waitFor(() => expect(onChanged).toHaveBeenCalled());
            expect(duplicateSchedule).toHaveBeenCalledWith('recurring_task:task-1');
            const [message, options] = toastSuccess.mock.calls[0];
            expect(message).toContain('Hourly price check (copy)');
            options.action.onClick();
            expect(push).toHaveBeenCalledWith('/tasks/task-2');
        });

        it('hands the schedule to the Agent that was picked', async () => {
            const updated = { ...recurring(), agentId: 'agent-2', agentName: 'Nora' };
            vi.mocked(reassignSchedule).mockResolvedValue({ ok: true, schedule: updated });
            const onChanged = vi.fn();
            render(<ScheduleRowMenu schedule={recurring()} onChanged={onChanged} />);
            await openMenu('Hourly price check');
            fireEvent.click(screen.getByTestId('schedule-control-reassign'));

            const confirm = await screen.findByTestId('schedule-reassign-confirm');
            expect(confirm).toHaveProperty('disabled', true);
            expect(screen.getByTestId('schedule-reassign-dialog').textContent).toContain('Max');
            await screen.findByText('Nora');
            fireEvent.change(screen.getByTestId('schedule-reassign-agent'), {
                target: { value: 'agent-2' },
            });
            fireEvent.click(screen.getByTestId('schedule-reassign-confirm'));

            await waitFor(() => expect(onChanged).toHaveBeenCalledWith(updated));
            expect(reassignSchedule).toHaveBeenCalledWith('recurring_task:task-1', 'agent-2');
            await waitFor(() =>
                expect(screen.queryByTestId('schedule-reassign-dialog')).toBeNull(),
            );
        });

        it('keeps the page and says so when the connection drops during a copy', async () => {
            vi.mocked(duplicateSchedule).mockRejectedValue(new TypeError('Failed to fetch'));
            const onChanged = vi.fn();
            render(<ScheduleRowMenu schedule={recurring()} onChanged={onChanged} />);
            await openMenu('Hourly price check');
            fireEvent.click(screen.getByTestId('schedule-control-duplicate'));

            await waitFor(() => expect(toastError).toHaveBeenCalledWith(`${T}.noAnswer`));
            expect(onChanged).not.toHaveBeenCalled();
        });

        it('keeps the dialog and the picked Agent when the connection drops', async () => {
            vi.mocked(reassignSchedule).mockRejectedValue(new TypeError('Failed to fetch'));
            render(<ScheduleRowMenu schedule={recurring()} />);
            await openMenu('Hourly price check');
            fireEvent.click(screen.getByTestId('schedule-control-reassign'));
            await screen.findByText('Nora');
            fireEvent.change(screen.getByTestId('schedule-reassign-agent'), {
                target: { value: 'agent-2' },
            });
            fireEvent.click(screen.getByTestId('schedule-reassign-confirm'));

            await waitFor(() => expect(toastError).toHaveBeenCalledWith(`${T}.noAnswer`));
            expect(screen.getByTestId('schedule-reassign-agent')).toHaveProperty(
                'value',
                'agent-2',
            );
        });

        it("opens the computer's own form for a command on a computer", async () => {
            const command = schedule(
                {
                    id: 'node_schedule:cmd-1',
                    sourceType: 'node_schedule',
                    ownerType: 'node',
                    ownerId: 'cmd-1',
                    ownerName: 'Nightly backup',
                    ownerLink: '/fleet/computers/node-1?tab=schedules',
                },
                { duplicate: true, reassign: true, disabledReasons: {} },
            );
            render(<ScheduleRowMenu schedule={command} />);
            await openMenu('Nightly backup');
            const base = '/fleet/computers/node-1?tab=schedules';
            expect(screen.getByTestId('schedule-control-duplicate').getAttribute('href')).toBe(
                `${base}&duplicate=cmd-1`,
            );
            expect(screen.getByTestId('schedule-control-reassign').getAttribute('href')).toBe(
                `${base}&edit=cmd-1`,
            );
        });
    });

    describe('the schedules of a Work', () => {
        const update = (controls: Partial<ScheduleControls>) =>
            schedule(
                {
                    id: 'work_schedule:work-1',
                    sourceType: 'work_schedule',
                    ownerName: 'Garden guide',
                    ownerLink: '/works/work-1/generator/schedule',
                },
                controls,
            );
        const sync = () =>
            schedule(
                { id: 'data_sync:work-1', sourceType: 'data_sync', ownerName: 'Garden guide' },
                { runNow: true, disabledReasons: { pause: 'managedOnWork' } },
            );
        const syncAnswer = (outcome: 'synced' | 'started' | 'skipped', reason: string | null) => ({
            ok: true as const,
            result: {
                kind: 'data-sync' as const,
                scheduleId: 'data_sync:work-1',
                workId: 'work-1',
                ownerLink: '/works/work-1',
                outcome,
                reason,
            },
        });
        const NAMED = '({"name":"Garden guide"})';

        it('starts the update of a Work and offers to open the Work', async () => {
            vi.mocked(runScheduleNow).mockResolvedValue({
                ok: true,
                result: {
                    kind: 'work-update',
                    scheduleId: 'work_schedule:work-1',
                    workId: 'work-1',
                    ownerLink: '/works/work-1/generator/schedule',
                    nextRunAt: null,
                },
            });
            render(
                <ScheduleRowMenu
                    schedule={update({ runNow: true, pause: true, disabledReasons: {} })}
                />,
            );
            await openMenu('Garden guide');
            fireEvent.click(screen.getByTestId('schedule-control-runNow'));

            await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
            const [message, options] = toastSuccess.mock.calls[0];
            expect(message).toBe(`${T}.workControls.updateStarted${NAMED}`);
            options.action.onClick();
            expect(push).toHaveBeenCalledWith('/works/work-1');
        });

        it('says why an update did not start, and where to go on', async () => {
            vi.mocked(runScheduleNow).mockResolvedValue({
                ok: true,
                result: {
                    kind: 'work-update',
                    scheduleId: 'work_schedule:work-1',
                    workId: 'work-1',
                    ownerLink: '/works/work-1/generator/schedule',
                    nextRunAt: null,
                    skipped: 'plan',
                },
            });
            render(<ScheduleRowMenu schedule={update({ runNow: true, disabledReasons: {} })} />);
            await openMenu('Garden guide');
            fireEvent.click(screen.getByTestId('schedule-control-runNow'));

            await waitFor(() => expect(toastError).toHaveBeenCalled());
            expect(toastSuccess).not.toHaveBeenCalled();
            const [message, options] = toastError.mock.calls[0];
            expect(message).toBe('dashboard.workDetail.schedule.notStarted.plan');
            options.action.onClick();
            expect(push).toHaveBeenCalledWith('/works/work-1/generator/schedule');
        });

        it('says what is missing when a Work cannot be resumed', async () => {
            const refusal = { ok: false as const, reasonKey: null, status: 400, runId: null };
            vi.mocked(resumeSchedule)
                .mockResolvedValueOnce({ ...refusal, code: 'PLAN_LIMIT_EXCEEDED' })
                .mockResolvedValueOnce({ ...refusal, code: 'RESUME_FAILED' });
            render(<ScheduleRowMenu schedule={update({ resume: true, disabledReasons: {} })} />);
            await openMenu('Garden guide');
            fireEvent.click(screen.getByTestId('schedule-control-resume'));
            await waitFor(() =>
                expect(toastError).toHaveBeenCalledWith(`${T}.workControls.planLimit`),
            );

            await openMenu('Garden guide');
            fireEvent.click(screen.getByTestId('schedule-control-resume'));
            await waitFor(() => expect(toastError).toHaveBeenCalledTimes(2));
            const [message, options] = toastError.mock.calls[1];
            expect(message).toBe(`${T}.workControls.resumeRefused${NAMED}`);
            options.action.onClick();
            expect(push).toHaveBeenCalledWith('/works/work-1/generator/schedule');
        });

        it('does not blame the Work when the connection drops during a resume', async () => {
            vi.mocked(resumeSchedule).mockRejectedValueOnce(new TypeError('Failed to fetch'));
            render(<ScheduleRowMenu schedule={update({ resume: true, disabledReasons: {} })} />);
            await openMenu('Garden guide');
            fireEvent.click(screen.getByTestId('schedule-control-resume'));

            await waitFor(() => expect(toastError).toHaveBeenCalledWith(`${T}.noAnswer`));
            expect(toastError).toHaveBeenCalledTimes(1);
        });

        it.each([
            ['synced', null, 'synced', toastSuccess],
            ['started', null, 'syncStarted', toastSuccess],
            ['skipped', 'retry-backoff', 'syncRetryLater', toastError],
            ['skipped', 'data-repo-too-large', 'syncSkipped', toastError],
        ] as const)('a data sync that was %s (%s) says so', async (outcome, reason, key, toast) => {
            vi.mocked(runScheduleNow).mockResolvedValue(syncAnswer(outcome, reason));
            render(<ScheduleRowMenu schedule={sync()} />);
            await openMenu('Garden guide');
            fireEvent.click(screen.getByTestId('schedule-control-runNow'));
            await waitFor(() => expect(toast).toHaveBeenCalled());
            expect(toast.mock.calls[0][0]).toBe(`${T}.workControls.${key}${NAMED}`);
        });
    });

    it('lists all six controls in order; disabled ones keep their place and show their reason', async () => {
        render(<ScheduleRowMenu schedule={schedule()} />);
        await openMenu('Docs link check');

        const order = ['runNow', 'pause', 'resume', 'edit', 'duplicate', 'reassign'].map(
            (control) => screen.getByTestId(`schedule-control-${control}`),
        );
        for (let index = 1; index < order.length; index += 1) {
            // Each control is rendered after the previous one.
            expect(
                order[index - 1].compareDocumentPosition(order[index]) &
                    Node.DOCUMENT_POSITION_FOLLOWING,
            ).toBeTruthy();
        }

        const runNowButton = screen.getByTestId('schedule-control-runNow').closest('button');
        expect(runNowButton?.hasAttribute('disabled')).toBe(true);
        expect(screen.getByTestId('schedule-control-runNow-reason').textContent).toBe(
            `${T}.controlReasons.managedOnWork`,
        );
        expect(screen.getByTestId('schedule-control-duplicate-reason').textContent).toBe(
            `${T}.controlReasons.noAuthoredForm`,
        );
        // Edit applies, so it is a link to the owning editor with no reason.
        expect(screen.getByTestId('schedule-control-edit').getAttribute('href')).toBe(
            '/works/work-1',
        );
        expect(screen.queryByTestId('schedule-control-edit-reason')).toBeNull();
        // The owner entry names what it opens.
        expect(screen.getByTestId('schedule-owner-entry').textContent).toContain(
            `${T}.actions.openWork`,
        );
    });

    it('runs a schedule now and says the next fire is unchanged', async () => {
        vi.mocked(runScheduleNow).mockResolvedValue({
            ok: true,
            result: {
                kind: 'run',
                scheduleId: 'recurring_task:t-1',
                runIds: ['run-1'],
                parked: false,
                queuedReason: null,
                taskId: 'i-1',
                nextRunAt: '2026-09-15T07:00:00.000Z',
            },
        });
        const onChanged = vi.fn();
        render(
            <ScheduleRowMenu
                onChanged={onChanged}
                schedule={schedule(
                    {
                        id: 'recurring_task:t-1',
                        sourceType: 'recurring_task',
                        ownerName: 'Morning scan',
                    },
                    { runNow: true, pause: true, disabledReasons: { resume: 'notPaused' } },
                )}
            />,
        );
        await openMenu('Morning scan');
        fireEvent.click(screen.getByTestId('schedule-control-runNow'));
        await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(`${T}.runNow.queuedToast`));
        // FL-13 (12bf1cc10): run-now now says whether the member confirmed a run on a computer.
        expect(runScheduleNow).toHaveBeenCalledWith('recurring_task:t-1', { confirm: false });
        expect(onChanged).toHaveBeenCalled();
    });

    it.each([
        ['a paused Agent', 'agent-paused', 'dashboard.queuedReason.agentPaused'],
        ['other runs', 'concurrency-limit', `${T}.runNow.parkedToast`],
        ['a reason without words', 'some-new-reason', `${T}.runNow.parkedToast`],
    ])('says that a run waits for %s', async (_what, queuedReason, sentence) => {
        const result = {
            kind: 'run' as const,
            scheduleId: 'recurring_task:t-1',
            runIds: ['run-1'],
            parked: true,
            queuedReason,
            taskId: 'i-1',
            nextRunAt: null,
        };
        vi.mocked(runScheduleNow).mockResolvedValue({ ok: true, result });
        render(<ScheduleRowMenu schedule={overLimitTask()} />);
        await openMenu('Quality loop');
        fireEvent.click(screen.getByTestId('schedule-control-runNow'));

        await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(sentence));
    });

    const morningScan = () =>
        schedule(
            {
                id: 'recurring_task:t-1',
                sourceType: 'recurring_task',
                ownerId: 't-1',
                ownerName: 'Morning scan',
            },
            { runNow: true, pause: true, disabledReasons: { resume: 'notPaused' } },
        );

    it('says a run may have started when no answer came, and offers to look for it', async () => {
        vi.mocked(runScheduleNow).mockRejectedValue(lostConnection());
        render(<ScheduleRowMenu schedule={morningScan()} />);
        await openMenu('Morning scan');
        fireEvent.click(screen.getByTestId('schedule-control-runNow'));

        await waitFor(() => expect(toastError).toHaveBeenCalled());
        const [text, options] = toastError.mock.calls[0];
        expect(text).toBe(`${T}.noAnswer`);
        expect(options.description).toBe('common.lostStart.mayHaveStarted');
        options.action.onClick();
        expect(push).toHaveBeenCalledWith('/tasks/t-1');
        expect(runScheduleNow).toHaveBeenCalledTimes(1);
    });

    it('does not claim that nothing was changed when a pause got no answer', async () => {
        vi.mocked(pauseSchedule).mockRejectedValue(lostConnection());
        render(<ScheduleRowMenu schedule={morningScan()} />);
        await openMenu('Morning scan');
        fireEvent.click(screen.getByTestId('schedule-control-pause'));

        await waitFor(() => expect(toastError).toHaveBeenCalledWith(`${T}.noAnswer`));
    });

    /** FL-13 (12bf1cc10, FR-25) — a Command schedule on a computer, which runs on a real machine. */
    function nodeSchedule(): ScheduleEntry {
        return schedule(
            {
                id: 'node_schedule:ns-1',
                sourceType: 'node_schedule',
                ownerType: 'node',
                ownerId: 'n-1',
                ownerName: 'Nightly backup',
                ownerLink: '/fleet/computers/n-1/schedules',
            },
            { runNow: true, disabledReasons: {} },
        );
    }

    it('asks before running a schedule on a computer, and sends the confirmation with the run', async () => {
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
        vi.mocked(runScheduleNow).mockResolvedValue({
            ok: true,
            result: {
                kind: 'run',
                scheduleId: 'node_schedule:ns-1',
                runIds: ['run-2'],
                parked: false,
                queuedReason: null,
                taskId: null,
                nextRunAt: null,
            },
        });
        render(<ScheduleRowMenu schedule={nodeSchedule()} />);
        await openMenu('Nightly backup');
        expect(screen.getByTestId('schedule-owner-entry').textContent).toContain(
            `${T}.actions.openComputer`,
        );
        fireEvent.click(screen.getByTestId('schedule-control-runNow'));

        await waitFor(() =>
            expect(runScheduleNow).toHaveBeenCalledWith('node_schedule:ns-1', { confirm: true }),
        );
        expect(confirm).toHaveBeenCalledWith(
            `${T}.runNow.confirmOnComputer({"name":"Nightly backup"})`,
        );
        confirm.mockRestore();
    });

    it('runs nothing on the computer when the member cancels the confirmation', async () => {
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
        render(<ScheduleRowMenu schedule={nodeSchedule()} />);
        await openMenu('Nightly backup');
        fireEvent.click(screen.getByTestId('schedule-control-runNow'));

        await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
        expect(runScheduleNow).not.toHaveBeenCalled();
        expect(toastSuccess).not.toHaveBeenCalled();
        confirm.mockRestore();
    });

    it('explains a refused run-now instead of failing silently', async () => {
        vi.mocked(runScheduleNow).mockResolvedValue({
            ok: false,
            code: 'SCHEDULE_ALREADY_RUNNING',
            reasonKey: null,
            status: 409,
            runId: 'run-0',
        });
        render(
            <ScheduleRowMenu
                schedule={schedule(
                    {
                        id: 'recurring_task:t-1',
                        sourceType: 'recurring_task',
                        ownerName: 'Morning scan',
                    },
                    { runNow: true, pause: true, disabledReasons: {} },
                )}
            />,
        );
        await openMenu('Morning scan');
        fireEvent.click(screen.getByTestId('schedule-control-runNow'));
        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith(`${T}.runNow.refused.alreadyRunning`),
        );
    });

    // Recurring Tasks overlap limit — the owner may run past the limit, but is asked first.
    function overLimitTask() {
        return schedule(
            { id: 'recurring_task:t-1', sourceType: 'recurring_task', ownerName: 'Quality loop' },
            { runNow: true, pause: true, disabledReasons: {} },
        );
    }

    it('asks before running past the open-instance limit, then sends force', async () => {
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
        vi.mocked(runScheduleNow)
            .mockResolvedValueOnce({
                ok: false,
                code: 'SCHEDULE_TOO_MANY_OPEN',
                reasonKey: null,
                status: 409,
                runId: null,
            })
            .mockResolvedValueOnce({
                ok: true,
                result: {
                    kind: 'run',
                    scheduleId: 'recurring_task:t-1',
                    runIds: ['run-3'],
                    parked: false,
                    queuedReason: null,
                    taskId: 'instance-3',
                    nextRunAt: null,
                },
            });
        render(<ScheduleRowMenu schedule={overLimitTask()} />);
        await openMenu('Quality loop');
        fireEvent.click(screen.getByTestId('schedule-control-runNow'));

        await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(`${T}.runNow.queuedToast`));
        expect(confirm).toHaveBeenCalledWith(
            `${T}.runNow.tooManyOpenConfirm({"name":"Quality loop"})`,
        );
        expect(runScheduleNow).toHaveBeenNthCalledWith(1, 'recurring_task:t-1', { confirm: false });
        expect(runScheduleNow).toHaveBeenNthCalledWith(2, 'recurring_task:t-1', {
            confirm: false,
            force: true,
        });
        confirm.mockRestore();
    });

    it('runs nothing more when the owner declines to run past the limit', async () => {
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
        vi.mocked(runScheduleNow).mockResolvedValue({
            ok: false,
            code: 'SCHEDULE_TOO_MANY_OPEN',
            reasonKey: null,
            status: 409,
            runId: null,
        });
        render(<ScheduleRowMenu schedule={overLimitTask()} />);
        await openMenu('Quality loop');
        fireEvent.click(screen.getByTestId('schedule-control-runNow'));

        await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
        expect(runScheduleNow).toHaveBeenCalledTimes(1);
        expect(toastError).not.toHaveBeenCalled();
        expect(toastSuccess).not.toHaveBeenCalled();
        confirm.mockRestore();
    });

    it('a Mission tick run-now points at the Mission, not a run', async () => {
        vi.mocked(runScheduleNow).mockResolvedValue({
            ok: true,
            result: {
                kind: 'mission-tick',
                scheduleId: 'mission_tick:m-1',
                missionId: 'm-1',
                ownerLink: '/missions/m-1',
                outcome: 'spawned',
                ideasCreated: 2,
                ideasQueued: null,
            },
        });
        render(
            <ScheduleRowMenu
                schedule={schedule(
                    {
                        id: 'mission_tick:m-1',
                        sourceType: 'mission_tick',
                        ownerType: 'mission',
                        ownerId: 'm-1',
                        ownerName: 'Idea scan',
                        ownerLink: '/missions/m-1',
                    },
                    {
                        runNow: true,
                        pause: true,
                        pauseNeedsAcknowledgement: true,
                        disabledReasons: {},
                    },
                )}
            />,
        );
        await openMenu('Idea scan');
        expect(screen.getByTestId('schedule-history-entry').textContent).toContain(
            `${T}.actions.seeIdeasRaised`,
        );
        fireEvent.click(screen.getByTestId('schedule-control-runNow'));
        await waitFor(() =>
            expect(toastSuccess).toHaveBeenCalledWith(`${T}.runNow.missionTickToast`),
        );
    });

    it('asks before pausing a Mission tick, and only pauses with the acknowledgement', async () => {
        vi.mocked(pauseSchedule).mockResolvedValue({ ok: true, schedule: schedule() });
        render(
            <ScheduleRowMenu
                schedule={schedule(
                    {
                        id: 'mission_tick:m-1',
                        sourceType: 'mission_tick',
                        ownerType: 'mission',
                        ownerName: 'Idea scan',
                        ownerLink: '/missions/m-1',
                    },
                    {
                        runNow: true,
                        pause: true,
                        pauseNeedsAcknowledgement: true,
                        disabledReasons: {},
                    },
                )}
            />,
        );
        await openMenu('Idea scan');
        fireEvent.click(screen.getByTestId('schedule-control-pause'));
        await waitFor(() =>
            expect(screen.getByTestId('schedule-mission-pause-confirm')).toBeTruthy(),
        );
        expect(pauseSchedule).not.toHaveBeenCalled();

        fireEvent.click(screen.getByTestId('schedule-mission-pause-confirm-button'));
        await waitFor(() =>
            expect(pauseSchedule).toHaveBeenCalledWith('mission_tick:m-1', {
                acknowledgeMissionPause: true,
            }),
        );
        await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(`${T}.pauseToast`));
    });

    it.each([
        [
            'pause',
            () => vi.mocked(pauseSchedule).mockRejectedValueOnce(new TypeError('Failed to fetch')),
        ],
        [
            'runNow',
            () => vi.mocked(runScheduleNow).mockRejectedValueOnce(new TypeError('Failed to fetch')),
        ],
    ])(
        'keeps the page and says so when the server does not answer %s',
        async (control, loseAnswer) => {
            loseAnswer();
            render(
                <ScheduleRowMenu
                    schedule={schedule(
                        { ownerName: 'Morning scan' },
                        { runNow: true, pause: true, disabledReasons: {} },
                    )}
                />,
            );
            await openMenu('Morning scan');
            fireEvent.click(screen.getByTestId(`schedule-control-${control}`));
            await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
            // A lost start also offers to look for the run, so only the text is the same.
            expect(toastError.mock.calls[0][0]).toBe(`${T}.noAnswer`);
            expect(
                screen.getByRole('button', {
                    name: `${T}.actions.menuLabel({"name":"Morning scan"})`,
                }),
            ).toBeInTheDocument();
        },
    );

    it('pauses and resumes a recurring Task directly', async () => {
        vi.mocked(pauseSchedule).mockResolvedValue({ ok: true, schedule: schedule() });
        vi.mocked(resumeSchedule).mockResolvedValue({ ok: true, schedule: schedule() });
        const { unmount } = render(
            <ScheduleRowMenu
                schedule={schedule(
                    {
                        id: 'recurring_task:t-1',
                        sourceType: 'recurring_task',
                        ownerName: 'Morning scan',
                    },
                    { runNow: true, pause: true, disabledReasons: { resume: 'notPaused' } },
                )}
            />,
        );
        await openMenu('Morning scan');
        fireEvent.click(screen.getByTestId('schedule-control-pause'));
        await waitFor(() =>
            expect(pauseSchedule).toHaveBeenCalledWith('recurring_task:t-1', {
                acknowledgeMissionPause: false,
            }),
        );
        unmount();

        render(
            <ScheduleRowMenu
                schedule={schedule(
                    {
                        id: 'recurring_task:t-1',
                        sourceType: 'recurring_task',
                        ownerName: 'Morning scan',
                        status: 'paused',
                    },
                    { runNow: true, resume: true, disabledReasons: { pause: 'alreadyPaused' } },
                )}
            />,
        );
        await openMenu('Morning scan');
        expect(screen.getByTestId('schedule-control-pause-reason').textContent).toBe(
            `${T}.controlReasons.alreadyPaused`,
        );
        fireEvent.click(screen.getByTestId('schedule-control-resume'));
        await waitFor(() => expect(resumeSchedule).toHaveBeenCalledWith('recurring_task:t-1'));
    });

    it('names the owner entry per source', () => {
        expect(ownerEntryKey({ sourceType: 'recurring_task' })).toBe('openTask');
        expect(ownerEntryKey({ sourceType: 'agent_heartbeat' })).toBe('openAgent');
        expect(ownerEntryKey({ sourceType: 'mission_tick' })).toBe('openMission');
        expect(ownerEntryKey({ sourceType: 'inbound_trigger' })).toBe('openTriggers');
        expect(ownerEntryKey({ sourceType: 'work_schedule' })).toBe('openWork');
        // FL-13 (12bf1cc10): a Command schedule opens its computer.
        expect(ownerEntryKey({ sourceType: 'node_schedule' })).toBe('openComputer');
    });
});
