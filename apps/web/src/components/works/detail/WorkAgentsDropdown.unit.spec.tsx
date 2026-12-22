import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Agent } from '@/lib/api/agents';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}));

const toastSuccess = vi.fn();
vi.mock('sonner', () => ({
    toast: { success: (...args: unknown[]) => toastSuccess(...args), error: vi.fn() },
}));

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
    Link: ({ children, href }: { children?: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

const pauseAgentAction = vi.fn();
const resumeAgentAction = vi.fn();
vi.mock('@/app/actions/agents', () => ({
    pauseAgentAction: (...args: unknown[]) => pauseAgentAction(...args),
    resumeAgentAction: (...args: unknown[]) => resumeAgentAction(...args),
    unassignAgentFromWorkAction: vi.fn(),
}));

vi.mock('./AssignWorkAgentDialog', () => ({ AssignWorkAgentDialog: () => null }));

import { WorkAgentsDropdown } from './WorkAgentsDropdown';

function agent(status: Agent['status']): Agent {
    return { id: 'agent-1', name: 'Researcher', title: null, status } as unknown as Agent;
}

async function openDropdown(status: Agent['status']) {
    const user = userEvent.setup();
    render(<WorkAgentsDropdown workId="work-1" agents={[agent(status)]} />);
    await user.click(screen.getByRole('button', { name: 'heading' }));
    return user;
}

/** The hover action of a row in the Work header's Agents menu. */
describe('WorkAgentsDropdown pause and resume', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        pauseAgentAction.mockResolvedValue(agent('paused'));
        resumeAgentAction.mockResolvedValue(agent('active'));
    });

    it.each(['active', 'running'] as const)('pauses a %s Agent', async (status) => {
        const user = await openDropdown(status);

        await user.click(await screen.findByRole('button', { name: 'pause' }));

        await waitFor(() => expect(pauseAgentAction).toHaveBeenCalledWith('agent-1'));
        expect(resumeAgentAction).not.toHaveBeenCalled();
        expect(toastSuccess).toHaveBeenCalledWith('pausedToast');
    });

    it('resumes a paused Agent', async () => {
        const user = await openDropdown('paused');

        await user.click(await screen.findByRole('button', { name: 'activate' }));

        await waitFor(() => expect(resumeAgentAction).toHaveBeenCalledWith('agent-1'));
        expect(pauseAgentAction).not.toHaveBeenCalled();
    });
});
