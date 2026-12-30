import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { AgentIdentityDto, AgentStatusDto } from '@ever-works/contracts';
import messages from '../../../messages/en.json';
import { AgentIdentityCard } from './AgentIdentityCard';

const getAgentIdentityAction = vi.fn();
const listAgentHeldAction = vi.fn();
const pauseAgentWithNoteAction = vi.fn();
const resumeAgentAction = vi.fn();
const refresh = vi.fn();
const toastSuccess = vi.fn();

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ refresh: () => refresh() }),
}));
vi.mock('sonner', () => ({
    toast: { success: (...args: unknown[]) => toastSuccess(...args), error: vi.fn() },
}));
vi.mock('@/app/actions/agents', () => ({
    getAgentIdentityAction: (...args: unknown[]) => getAgentIdentityAction(...args),
    listAgentHeldAction: (...args: unknown[]) => listAgentHeldAction(...args),
    pauseAgentWithNoteAction: (...args: unknown[]) => pauseAgentWithNoteAction(...args),
    resumeAgentAction: (...args: unknown[]) => resumeAgentAction(...args),
    unarchiveAgentAction: vi.fn(),
}));

function identityOf(lifecycle: string, status: Partial<AgentStatusDto>): AgentIdentityDto {
    return {
        agent: {
            id: 'a1',
            name: 'Nora',
            slug: 'nora',
            title: 'Writer',
            status: lifecycle,
            avatarMode: 'initials',
            avatarIcon: null,
        },
        status: { agentId: 'a1', reason: 'idle', inFlightCount: 0, heldCount: 0, ...status },
        level: { value: null, driftCount: 0, readiness: null },
        notesPreview: null,
        personalityPreview: null,
        workingOn: null,
        nextRunAt: null,
    };
}

function show(identity: AgentIdentityDto) {
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <AgentIdentityCard initial={identity} avatar={<span>N</span>}>
                <span>nora</span>
            </AgentIdentityCard>
        </NextIntlClientProvider>,
    );
}

describe('AgentIdentityCard', () => {
    beforeEach(() => {
        getAgentIdentityAction.mockReset().mockResolvedValue(null);
        listAgentHeldAction.mockReset().mockResolvedValue({ total: 0, items: [] });
        pauseAgentWithNoteAction.mockReset().mockResolvedValue({ ok: true, alreadyPaused: true });
        resumeAgentAction.mockReset().mockResolvedValue({ releasedCount: 2 });
        refresh.mockReset();
        toastSuccess.mockReset();
    });

    it('opens the pause dialog for an active Agent', async () => {
        show(identityOf('active', {}));

        await userEvent.click(screen.getByTestId('agent-card-pause'));

        expect(await screen.findByRole('dialog')).toBeTruthy();
    });

    it('keeps the title with the name, the buttons follow', () => {
        show(identityOf('active', { reason: 'idle' }));

        const title = screen.getByText('Writer');
        const pause = screen.getByTestId('agent-card-pause');
        const order = title.compareDocumentPosition(pause);
        expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('breaks a word of the title that is wider than a phone', () => {
        show(identityOf('active', { reason: 'idle' }));

        expect(screen.getByText('Writer')).toHaveClass('break-words', 'sm:truncate');
    });

    it('says that Level and Personality are not set', () => {
        show(identityOf('active', {}));

        expect(screen.getByText('Level not set')).toBeTruthy();
        expect(screen.getByText('No personality set')).toBeTruthy();
    });

    it('says once that an active Agent stands still at its cap, with nothing to resume', () => {
        const status: Partial<AgentStatusDto> = { reason: 'stoppedAtACap', capScope: 'agent' };
        show(identityOf('active', status));

        expect(screen.getByText('Stopped at a spending cap')).toBeTruthy();
        expect(screen.queryByText('Active')).toBeNull();
        expect(screen.getByTestId('agent-card-pause')).toBeTruthy();
    });

    it('lists what waits while the Agent is paused, and lets it through on resume', async () => {
        listAgentHeldAction.mockResolvedValue({
            total: 2,
            items: [
                {
                    runId: 'r1',
                    kind: 'task',
                    title: 'Write the price page',
                    taskId: 't1',
                    heldAt: '2026-12-28T10:00:00.000Z',
                },
                { runId: 'r2', kind: 'chat', title: null, heldAt: '2026-12-28T10:05:00.000Z' },
            ],
        });
        show(identityOf('paused', { reason: 'pausedByYou', heldCount: 2 }));

        const task = await screen.findByRole('link', { name: 'Write the price page' });
        expect(task.getAttribute('href')).toContain('t1');
        expect(screen.getByText('Chat reply')).toBeTruthy();

        await userEvent.click(screen.getByTestId('agent-held-resume'));

        await waitFor(() => expect(refresh).toHaveBeenCalled());
        expect(resumeAgentAction).toHaveBeenCalledWith('a1');
        expect(toastSuccess).toHaveBeenCalledWith('Resumed. 2 waiting runs were started.');
    });

    it('shows what the last resume left waiting, and how to start it', async () => {
        listAgentHeldAction.mockResolvedValue({
            total: 1,
            items: [
                {
                    runId: 'r51',
                    kind: 'task',
                    title: 'Check the links',
                    taskId: 't51',
                    heldAt: '2026-12-28T10:00:00.000Z',
                },
            ],
        });
        show(identityOf('active', { heldCount: 1 }));

        expect(await screen.findByRole('link', { name: 'Check the links' })).toBeTruthy();
        expect(screen.getByText('Still waiting after the last resume')).toBeTruthy();
        expect(screen.getByText(/To start them now, pause Nora and resume it\./)).toBeTruthy();
        expect(screen.queryByTestId('agent-held-resume')).toBeNull();
        expect(screen.queryByText(/waiting for it to resume/)).toBeNull();
    });

    it('stops the run that still finishes after a pause', async () => {
        show(identityOf('paused', { reason: 'pausedByYou', inFlightCount: 1 }));

        expect(screen.getByText('1 run is still finishing.')).toBeTruthy();
        await userEvent.click(screen.getByTestId('agent-stop-in-flight'));

        await waitFor(() =>
            expect(pauseAgentWithNoteAction).toHaveBeenCalledWith('a1', { stopInFlight: true }),
        );
    });
});
