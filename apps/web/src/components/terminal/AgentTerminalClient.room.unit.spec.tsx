import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'en',
}));
vi.mock('./TerminalPane', () => ({ TerminalPane: () => null }));

import { AgentTerminalClient } from './AgentTerminalClient';

const RUN = {
    id: 'run-1',
    status: 'running' as const,
    triggerKind: 'manual' as const,
    createdAt: '2026-08-23T00:00:00.000Z',
    summary: null,
};

it('moves the start button to a second line where the row is too narrow', () => {
    render(<AgentTerminalClient agentId="agent-1" initialRunId={RUN.id} runs={[RUN]} />);

    const picker = screen.getByTestId('terminal-run-picker');
    const start = screen.getByTestId('terminal-start-session');

    expect(start.parentElement).toBe(picker.parentElement);
    expect(picker.parentElement).toHaveClass('flex-wrap');
    expect(picker).toHaveClass('min-w-0');
});
