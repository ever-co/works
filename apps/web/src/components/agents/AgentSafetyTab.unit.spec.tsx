import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ResolvedLadder, ResolvedLadderEntry } from '@ever-works/contracts';
import en from '../../../messages/en.json';

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ refresh: vi.fn() }),
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/actions/settings/safety', () => ({
    setSafetyRungAction: vi.fn(),
    revertSafetyRungAction: vi.fn(),
}));

import { revertSafetyRungAction, setSafetyRungAction } from '@/app/actions/settings/safety';
import { AgentSafetyNotes, AgentSafetyTab } from './AgentSafetyTab';

const setRung = vi.mocked(setSafetyRungAction);
const revertRung = vi.mocked(revertSafetyRungAction);

const commands: ResolvedLadderEntry = {
    category: 'machine.run',
    rung: 'auto',
    decidedBy: 'workspace',
    ceiling: 'auto',
    draftable: false,
    defaultRung: 'ask',
    workspaceRung: null,
    grantId: 'workspace-row',
    enforced: true,
};
const publish: ResolvedLadderEntry = {
    category: 'publish.external',
    rung: 'ask',
    decidedBy: 'default',
    ceiling: 'ask',
    draftable: true,
    defaultRung: 'ask',
    workspaceRung: null,
    grantId: null,
    enforced: false,
};
const narrowedPublish: ResolvedLadderEntry = {
    ...publish,
    rung: 'off',
    decidedBy: 'agent',
    workspaceRung: 'ask',
    grantId: 'agent-row',
    enforced: true,
};

function ladderOf(...entries: ResolvedLadderEntry[]): ResolvedLadder {
    return { agentId: 'agent-1', entries, safeMode: false };
}

function tab({
    ladder = ladderOf(commands, publish),
    workspaceLadder = ladderOf(commands, publish),
    canEdit = true,
} = {}) {
    return (
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
            <AgentSafetyTab
                agentId="agent-1"
                agentName="Nina"
                ladder={ladder}
                workspaceLadder={workspaceLadder}
                canEdit={canEdit}
            />
        </NextIntlClientProvider>
    );
}

function show(props: Parameters<typeof tab>[0] = {}) {
    return render(tab(props));
}

const cell = (id: string) => screen.getByTestId(`rung-${id}`);

async function click(element: HTMLElement) {
    fireEvent.click(element);
    await act(() => Promise.resolve());
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe('AgentSafetyTab', () => {
    it('narrows one agent at once and says what the workspace allows', async () => {
        const narrowed: ResolvedLadderEntry = {
            ...commands,
            rung: 'ask',
            decidedBy: 'agent',
            workspaceRung: 'auto',
            grantId: 'agent-row',
        };
        setRung.mockResolvedValue({
            success: true,
            data: ladderOf(narrowed, publish),
            error: null,
        });
        show();
        await click(cell('machine.run-ask'));

        expect(setRung).toHaveBeenCalledWith({
            scopeType: 'agent',
            scopeId: 'agent-1',
            category: 'machine.run',
            rung: 'ask',
        });
        expect(screen.getByText('Narrowed here. The workspace allows Auto.')).toBeInTheDocument();
        expect(screen.getByTestId('agent-safety-count')).toHaveTextContent('1 of 2');
    });

    it('can hold this agent to a starting setting the workspace does not enforce', async () => {
        const held: ResolvedLadderEntry = {
            ...publish,
            decidedBy: 'agent',
            workspaceRung: 'ask',
            grantId: 'agent-row',
            enforced: true,
        };
        setRung.mockResolvedValue({ success: true, data: ladderOf(commands, held), error: null });
        show();
        await click(screen.getByTestId('hold-publish.external'));

        expect(setRung).toHaveBeenCalledWith(expect.objectContaining({ rung: 'ask' }));
        expect(screen.getByText('Set for this agent only')).toBeInTheDocument();
    });

    it('never moves an agent up: it points to the way that works', async () => {
        const askOnly = { ...commands, rung: 'ask' as const };
        show({ ladder: ladderOf(askOnly, narrowedPublish) });

        await click(cell('machine.run-auto'));
        expect(screen.getByTestId('agent-ladder-note-narrow-only')).toHaveTextContent(
            'You can only narrow here.',
        );
        expect(screen.getByRole('link', { name: 'Open the workspace ladder' })).toHaveAttribute(
            'href',
            '/settings/safety#trust-ladder',
        );

        await click(cell('publish.external-draft'));
        expect(screen.getByTestId('agent-ladder-note-go-back-first')).toBeInTheDocument();

        await click(cell('publish.external-auto'));
        expect(screen.getByTestId('agent-ladder-note-ceiling')).toBeInTheDocument();
        expect(setRung).not.toHaveBeenCalled();
    });

    it('asks for the name before a rung goes that was the only one holding the agent', async () => {
        revertRung.mockResolvedValue({
            success: true,
            data: ladderOf(commands, publish),
            error: null,
        });
        show({ ladder: ladderOf(commands, narrowedPublish) });
        await click(screen.getByTestId('revert-publish.external'));

        expect(screen.getByTestId('rung-dialog')).toHaveTextContent('without asking you');
        expect(screen.getByTestId('rung-dialog-confirm')).toBeDisabled();

        fireEvent.change(screen.getByTestId('rung-dialog-name'), {
            target: { value: 'publish or merge' },
        });
        await click(screen.getByTestId('rung-dialog-confirm'));
        expect(revertRung).toHaveBeenCalledWith('agent-row', 'agent-1');
        expect(screen.queryByTestId('rung-dialog')).toBeNull();
    });

    it('keeps the typed name when taking the rung back did not work', async () => {
        revertRung.mockResolvedValueOnce({ success: false, data: null, error: 'Try again.' });
        show({ ladder: ladderOf(commands, narrowedPublish) });
        await click(screen.getByTestId('revert-publish.external'));
        fireEvent.change(screen.getByTestId('rung-dialog-name'), {
            target: { value: 'Publish or merge' },
        });
        await click(screen.getByTestId('rung-dialog-confirm'));

        expect(screen.getByTestId('rung-dialog-name')).toHaveValue('Publish or merge');
        expect(screen.getByTestId('rung-dialog-confirm')).toBeEnabled();
    });

    it('drops the question when the page shows that the rung is gone already', async () => {
        const { rerender } = show({ ladder: ladderOf(commands, narrowedPublish) });
        await click(screen.getByTestId('revert-publish.external'));
        expect(screen.getByTestId('rung-dialog')).toBeInTheDocument();

        rerender(tab({ ladder: ladderOf(commands, publish) }));
        expect(screen.queryByTestId('rung-dialog')).toBeNull();
    });

    it('needs no typing when the workspace rung holds the agent again', async () => {
        const enforced = { ...publish, decidedBy: 'workspace' as const, enforced: true };
        show({
            ladder: ladderOf(commands, narrowedPublish),
            workspaceLadder: ladderOf(commands, enforced),
        });
        await click(screen.getByTestId('revert-publish.external'));

        expect(screen.getByTestId('rung-dialog')).toHaveTextContent('Ask');
        expect(screen.queryByTestId('rung-dialog-name')).toBeNull();
        expect(screen.getByTestId('rung-dialog-confirm')).toBeEnabled();
    });

    it('changes nothing for a member who is not the owner', async () => {
        show({ ladder: ladderOf(commands, narrowedPublish), canEdit: false });
        await click(cell('machine.run-off'));

        expect(setRung).not.toHaveBeenCalled();
        expect(screen.queryByTestId('revert-publish.external')).toBeNull();
    });
});

describe('AgentSafetyNotes', () => {
    it('leads to the guardrails card of this agent', () => {
        render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
                <AgentSafetyNotes agentId="agent-1" agentName="Nina" />
            </NextIntlClientProvider>,
        );
        expect(screen.getByRole('link', { name: 'Open the guardrails' })).toHaveAttribute(
            'href',
            '/agents/agent-1#guardrails',
        );
    });
});
