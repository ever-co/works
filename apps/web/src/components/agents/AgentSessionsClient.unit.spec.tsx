import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import type { AgentRunSession } from '@/lib/api/agents.shared';
import { AgentSessionsClient } from './AgentSessionsClient';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/agents', () => ({ listRunSessionsAction: vi.fn() }));
vi.mock('@/lib/hooks/use-session-polling', () => ({ useSessionPolling: vi.fn() }));

function heldRunOf(agentId: string): AgentRunSession {
    const run: Partial<AgentRunSession> = {
        id: `run-of-${agentId}`,
        agentId,
        status: 'queued',
        triggerKind: 'task',
        workId: null,
        queuedReason: 'agent-paused',
    };
    return run as AgentRunSession;
}

describe('AgentSessionsClient', () => {
    it('calls an Agent paused only while it is', () => {
        const agents = { paused: true, running: false };
        const ids = [...Object.keys(agents), 'not-loaded'];
        render(
            <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                <AgentSessionsClient
                    initialSessions={ids.map(heldRunOf)}
                    agentNames={{}}
                    pausedAgents={agents}
                    workNames={{}}
                />
            </NextIntlClientProvider>,
        );

        const { agentPaused, other } = messages.dashboard.queuedReason;
        const reasons = screen.getAllByTestId('agent-session-queued-reason');
        expect(reasons[0]).toHaveTextContent(agentPaused);
        expect(reasons[1]).toHaveTextContent(other);
        expect(reasons[2]).toHaveTextContent(agentPaused);
    });
});
