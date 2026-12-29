import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { SkillCardState, SkillOpenRepair, SkillReadinessDetail } from '@ever-works/contracts';
import type { SkillBinding, SkillReadiness } from '@/lib/api/skills';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, params?: Record<string, string | number>) => {
        if (!params) return key;
        return `${key}(${Object.values(params).join(',')})`;
    },
    useFormatter: () => ({ relativeTime: () => '4 minutes ago' }),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
}));
vi.mock('@/app/actions/skills', () => ({
    repairSkillAction: vi.fn(),
    listSkillBindingsAction: vi.fn(),
    loadBindingTargetOptionsAction: vi.fn(async () => [{ id: 'agent-1', label: 'Wren (wren)' }]),
}));
vi.mock('@/app/actions/agents', () => ({
    listAgentOptionsAction: vi.fn(async () => [
        { id: 'agent-2', name: 'Mira', slug: 'mira', status: 'active' },
        { id: 'agent-1', name: 'Wren', slug: 'wren', status: 'active' },
    ]),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn() } }));

import { toast } from 'sonner';
import { listAgentOptionsAction } from '@/app/actions/agents';
import { listSkillBindingsAction, repairSkillAction } from '@/app/actions/skills';
import { SkillRepairActions } from './SkillRepairActions';

const SKILL = { id: 'skill-1', title: 'Weekly report' };
const READY: SkillReadiness = {
    id: SKILL.id,
    readiness: 'ready',
    readinessDetail: null,
    readinessCheckedAt: null,
    cardState: 'ready',
    openRepair: null,
};
const OPEN_REPAIR: SkillOpenRepair = {
    taskId: 'task-1',
    taskSlug: 'T-1',
    agentId: 'agent-1',
    agentName: 'Wren',
    openedAt: '2026-12-28T11:00:00.000Z',
    openedById: 'user-1',
};

function detailOf(over: Partial<SkillReadinessDetail>): SkillReadinessDetail {
    return {
        requirements: [],
        boundTargetCount: 1,
        mutedBindingCount: 0,
        evaluatedForAgentIds: ['agent-1'],
        evaluatedAt: '2026-12-28T10:00:00.000Z',
        ...over,
    };
}

const MISSING = detailOf({
    requirements: [
        {
            kind: 'connection',
            id: 'billing-api',
            status: 'missing',
            reason: 'notConnected',
            fixTarget: { surface: 'connections', ref: 'billing-api' },
        },
        {
            kind: 'credential',
            id: 'stripe_key',
            status: 'missing',
            reason: 'notSet',
            fixTarget: { surface: 'credentials', ref: 'stripe_key' },
        },
        {
            kind: 'tool',
            id: 'createTask',
            status: 'refused',
            reason: 'refusedByGrants',
            fixTarget: { surface: 'access', ref: 'agent-1' },
        },
    ],
});

function show(
    state: SkillCardState,
    detail: SkillReadinessDetail | null = null,
    openRepair: SkillOpenRepair | null = null,
) {
    const onRepaired = vi.fn();
    const onAlreadyOpen = vi.fn();
    render(
        <SkillRepairActions
            skill={SKILL}
            state={state}
            detail={detail}
            openRepair={openRepair}
            onRepaired={onRepaired}
            onAlreadyOpen={onAlreadyOpen}
        />,
    );
    return { onRepaired, onAlreadyOpen };
}

beforeAll(() => {
    // jsdom does not lay out, so it has no scrolling either.
    Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
    vi.mocked(repairSkillAction).mockReset();
    vi.mocked(listSkillBindingsAction).mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.warning).mockReset();
});

it.each([
    ['ready', false, false],
    ['disabled', false, false],
    ['needs_review', false, false],
    ['unknown', false, true],
    ['check_failed', false, true],
    ['needs_setup', true, true],
    ['missing_requirements', true, true],
    ['blocked_by_access', true, true],
] as const)('%s: a choice to fix it here %s, an Agent to ask %s', (state, canFix, canAsk) => {
    show(state);

    expect(screen.queryByTestId('skill-repair-here') !== null).toBe(canFix);
    expect(screen.queryByTestId('skill-repair-ask') !== null).toBe(canAsk);
});

it('links to the Task instead of the buttons while an Agent is on it', () => {
    show('missing_requirements', MISSING, OPEN_REPAIR);

    const note = screen.getByTestId('skill-open-repair');
    expect(note.textContent).toContain('fixing(Wren) openedAgo(4 minutes ago)');
    expect(within(note).getByRole('link').getAttribute('href')).toBe('/tasks/task-1');
    expect(screen.queryByTestId('skill-repair-here')).toBeNull();
    expect(screen.queryByTestId('skill-repair-ask')).toBeNull();
});

it('leads from each missing item to its row, and says who sets what the person can not', async () => {
    show('missing_requirements', MISSING);

    fireEvent.click(screen.getByTestId('skill-repair-here'));

    const [connection, credential, tool] = within(
        await screen.findByTestId('skill-repair-items'),
    ).getAllByRole('listitem');
    expect(within(connection).getByRole('link').getAttribute('href')).toBe(
        '/settings/connections#connection-billing-api',
    );
    expect(within(tool).getByRole('link').getAttribute('href')).toBe(
        '/agents/agent-1/capabilities#tool-createTask',
    );
    expect(credential.textContent).toContain('stripe_key');
    expect(credential.textContent).toContain('fixCredentialHint');
    expect((within(credential).getByRole('button') as HTMLButtonElement).disabled).toBe(true);
    const ask = await screen.findByRole('button', { name: 'askNamed(Wren)' });
    expect((ask as HTMLButtonElement).disabled).toBe(false);
});

it('counts what is missing the way the badge does, without what fits and is met', async () => {
    const requirements = [
        ...MISSING.requirements,
        { kind: 'tool' as const, id: 'readTask', status: 'met' as const },
    ];
    show('missing_requirements', { ...MISSING, requirements, truncated: true, truncatedCount: 5 });

    fireEvent.click(screen.getByTestId('skill-repair-here'));

    expect(await screen.findByText('missingCount(2)')).toBeTruthy();
    expect(within(screen.getByTestId('skill-repair-items')).getAllByRole('listitem')).toHaveLength(
        3,
    );
    expect(screen.queryByText('truncated(5)')).toBeNull();
});

it('hands the repair to the Agent the Skill reaches, by name', async () => {
    const repaired = { ...READY, cardState: 'missing_requirements', openRepair: OPEN_REPAIR };
    vi.mocked(repairSkillAction).mockResolvedValue({
        success: true,
        repair: { action: 'delegate', runState: 'started', readiness: repaired as SkillReadiness },
    });
    const { onRepaired } = show('missing_requirements', MISSING);

    fireEvent.click(screen.getByTestId('skill-repair-ask'));
    fireEvent.click(await screen.findByRole('button', { name: 'askNamed(Wren)' }));

    await waitFor(() => expect(onRepaired).toHaveBeenCalledWith(repaired));
    expect(repairSkillAction).toHaveBeenCalledWith(SKILL.id, {
        action: 'delegate',
        agentId: 'agent-1',
        restart: false,
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('handedOver(Wren)'));
});

it('begins with an Agent that is not paused', async () => {
    vi.mocked(listAgentOptionsAction).mockResolvedValueOnce([
        { id: 'agent-1', name: 'Wren', slug: 'wren', status: 'paused' },
        { id: 'agent-2', name: 'Mira', slug: 'mira', status: 'active' },
    ]);
    show('missing_requirements', MISSING);

    fireEvent.click(screen.getByTestId('skill-repair-ask'));

    expect(await screen.findByRole('button', { name: 'askNamed(Mira)' })).toBeTruthy();
});

it('closes the repair dialog with a button, for a screen without an Escape key', async () => {
    show('missing_requirements', MISSING);
    fireEvent.click(screen.getByTestId('skill-repair-here'));
    await screen.findByTestId('skill-repair-dialog');

    fireEvent.click(screen.getByRole('button', { name: 'close' }));

    await waitFor(() => expect(screen.queryByTestId('skill-repair-dialog')).toBeNull());
});

it('says that the Task is there when its run did not start', async () => {
    vi.mocked(repairSkillAction).mockResolvedValue({
        success: true,
        repair: { action: 'delegate', runState: 'failed', readiness: READY },
    });
    show('unknown');

    fireEvent.click(screen.getByTestId('skill-repair-ask'));
    fireEvent.click(await screen.findByRole('button', { name: 'askNamed(Mira)' }));

    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith('notStarted(Mira)'));
});

it('shows the repair that is open already, and starts over when asked to', async () => {
    vi.mocked(repairSkillAction).mockResolvedValueOnce({
        success: false,
        reason: 'repairInProgress',
        openRepair: OPEN_REPAIR,
    });
    vi.mocked(repairSkillAction).mockResolvedValueOnce({
        success: true,
        repair: { action: 'delegate', runState: 'started', readiness: READY },
    });
    const { onAlreadyOpen } = show('missing_requirements', MISSING);

    fireEvent.click(screen.getByTestId('skill-repair-ask'));
    fireEvent.click(await screen.findByRole('button', { name: 'askNamed(Wren)' }));

    const shown = await screen.findByTestId('skill-repair-already-open');
    expect(within(shown).getByRole('link').getAttribute('href')).toBe('/tasks/task-1');
    expect(onAlreadyOpen).toHaveBeenCalledWith(OPEN_REPAIR);

    fireEvent.click(within(shown).getByTestId('skill-repair-start-over'));
    await waitFor(() =>
        expect(repairSkillAction).toHaveBeenLastCalledWith(SKILL.id, {
            action: 'delegate',
            agentId: 'agent-1',
            restart: true,
        }),
    );
});

it('attaches a Skill that is attached to nothing, once a target is chosen', async () => {
    vi.mocked(repairSkillAction).mockResolvedValue({
        success: true,
        repair: { action: 'attach', bindingId: 'binding-1', readiness: READY },
    });
    const { onRepaired } = show('needs_setup', detailOf({ boundTargetCount: 0 }));

    fireEvent.click(screen.getByTestId('skill-repair-here'));
    fireEvent.click(await screen.findByTestId('skill-attach-submit'));
    expect(screen.getByRole('alert').textContent).toBe('targetRequired');
    expect(repairSkillAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText('attachLabel'));
    fireEvent.click(await screen.findByRole('option', { name: 'tenant' }));
    fireEvent.click(screen.getByTestId('skill-attach-submit'));

    await waitFor(() => expect(onRepaired).toHaveBeenCalledWith(READY));
    expect(repairSkillAction).toHaveBeenCalledWith(SKILL.id, {
        action: 'attach',
        targetType: 'tenant',
    });
});

it('keeps the attach form open and says why when the person may not attach there', async () => {
    vi.mocked(repairSkillAction).mockResolvedValue({ success: false, reason: 'notAllowed' });
    const { onRepaired } = show('needs_setup', detailOf({ boundTargetCount: 0 }));

    fireEvent.click(screen.getByTestId('skill-repair-here'));
    fireEvent.click(await screen.findByLabelText('attachLabel'));
    fireEvent.click(await screen.findByRole('option', { name: 'tenant' }));
    fireEvent.click(screen.getByTestId('skill-attach-submit'));

    expect((await screen.findByRole('alert')).textContent).toBe('notAllowed');
    expect(onRepaired).not.toHaveBeenCalled();
});

it('names the bindings that are off, then switches them on', async () => {
    const muted = {
        id: 'binding-1',
        targetType: 'agent',
        targetId: 'agent-1',
        injectIntoAgent: false,
    } as SkillBinding;
    vi.mocked(listSkillBindingsAction).mockResolvedValue([muted]);
    vi.mocked(repairSkillAction).mockResolvedValue({
        success: true,
        repair: { action: 'unmute', unmutedCount: 1, readiness: READY },
    });
    const { onRepaired } = show(
        'needs_setup',
        detailOf({ boundTargetCount: 1, mutedBindingCount: 1 }),
    );

    fireEvent.click(screen.getByTestId('skill-repair-here'));
    expect(await screen.findByText('Wren (wren)')).toBeTruthy();
    fireEvent.click(screen.getByTestId('skill-repair-unmute'));

    await waitFor(() => expect(onRepaired).toHaveBeenCalledWith(READY));
    expect(repairSkillAction).toHaveBeenCalledWith(SKILL.id, { action: 'unmute' });
});
