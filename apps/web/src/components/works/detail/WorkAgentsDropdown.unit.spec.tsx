import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Agent } from '@/lib/api/agents';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}));

const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock('sonner', () => ({
    toast: {
        success: (...args: unknown[]) => toastSuccess(...args),
        error: (...args: unknown[]) => toastError(...args),
    },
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

// The menu renders open: only the actions of a row are under test.
vi.mock('@/components/ui/dropdown-menu', () => {
    const Passthrough = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
    return {
        DropdownMenu: Passthrough,
        DropdownMenuContent: Passthrough,
        DropdownMenuItem: Passthrough,
        DropdownMenuLabel: Passthrough,
        DropdownMenuSeparator: () => null,
        DropdownMenuTrigger: Passthrough,
    };
});
vi.mock('./AssignWorkAgentDialog', () => ({ AssignWorkAgentDialog: () => null }));

import { WorkAgentsDropdown } from './WorkAgentsDropdown';

function agent(status: Agent['status']): Agent {
    return { id: 'agent-1', name: 'Researcher', title: null, status } as unknown as Agent;
}

function renderDropdown(status: Agent['status']) {
    render(<WorkAgentsDropdown workId="work-1" agents={[agent(status)]} />);
    return userEvent.setup();
}

/** The hover action of a row in the Work header's Agents menu. */
describe('WorkAgentsDropdown pause and resume', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        pauseAgentAction.mockResolvedValue(agent('paused'));
        resumeAgentAction.mockResolvedValue(agent('active'));
    });

    it.each(['active', 'running'] as const)('pauses an Agent that is %s', async (status) => {
        const user = renderDropdown(status);

        await user.click(screen.getByRole('button', { name: 'pause' }));

        await waitFor(() => expect(pauseAgentAction).toHaveBeenCalledWith('agent-1'));
        expect(resumeAgentAction).not.toHaveBeenCalled();
        expect(toastSuccess).toHaveBeenCalledWith('pausedToast');
    });

    it('resumes a paused Agent', async () => {
        const user = renderDropdown('paused');

        await user.click(screen.getByRole('button', { name: 'activate' }));

        await waitFor(() => expect(resumeAgentAction).toHaveBeenCalledWith('agent-1'));
        expect(pauseAgentAction).not.toHaveBeenCalled();
    });

    it('says in its own words that a pause was refused', async () => {
        pauseAgentAction.mockRejectedValue(new Error('Minified React error #441'));
        const user = renderDropdown('active');

        await user.click(screen.getByRole('button', { name: 'pause' }));

        await waitFor(() => expect(toastError).toHaveBeenCalledWith('statusUpdateFailed'));
        expect(toastSuccess).not.toHaveBeenCalled();
    });
});
