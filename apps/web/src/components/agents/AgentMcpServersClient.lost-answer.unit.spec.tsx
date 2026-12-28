import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderInEnglish } from '@/lib/__tests__/english-texts';
import { lostConnection, noAnswer } from '@/lib/__tests__/lost-connection';

const bindings = vi.hoisted(() => ({
    listAgentMcpServersAction: vi.fn(),
    setAgentMcpBindingAction: vi.fn(),
    clearAgentMcpBindingAction: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/app/actions/mcp-connections', () => bindings);

import type { AgentMcpServerState } from '@/lib/api/mcp-connections';
import { AgentMcpServersClient } from './AgentMcpServersClient';

const CONNECTION = {
    connection: { id: 'connection-1', name: 'garden', enabled: true },
    effectiveEnabled: false,
    bindingSource: 'workspace',
} as unknown as AgentMcpServerState;

describe('the tools of an Agent when the connection drops', () => {
    beforeEach(() => vi.clearAllMocks());

    it('says so and gives the switch back', async () => {
        bindings.setAgentMcpBindingAction.mockRejectedValue(lostConnection());
        renderInEnglish(
            <AgentMcpServersClient agentId="agent-1" initial={{ data: [CONNECTION] }} />,
        );
        fireEvent.click(screen.getByTestId('agent-mcp-toggle-garden'));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith(noAnswer));
        expect(bindings.listAgentMcpServersAction).not.toHaveBeenCalled();
        await waitFor(() => expect(screen.getByTestId('agent-mcp-toggle-garden')).toBeEnabled());
    });
});
