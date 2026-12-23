import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { FleetCommandRunView } from '@ever-works/contracts';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'en',
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('./commands.client', () => ({ commandsClient: { fullOutput: vi.fn() } }));

import { CommandRunCard } from './CommandRunCard';

it('writes a long result under the name of the computer instead of past the edge of the card', () => {
    const run = {
        id: 'run-1',
        commandId: 'command-1',
        nodeId: 'node-1',
        nodeName: 'Studio desk',
        status: 'failed',
        failedReason: 'link-lost',
        exitCode: null,
        error: null,
        startedAt: '2026-12-22T10:00:00.000Z',
        endedAt: '2026-12-22T10:01:34.000Z',
        durationMs: 94_000,
        outputHead: 'Reading the catalogue',
        outputTail: '',
        truncated: false,
        capped: false,
        hasFullOutput: false,
    } as unknown as FleetCommandRunView;

    render(<CommandRunCard run={run} />);

    const result = screen.getByTestId('fleet-command-card-end');
    expect(result.parentElement).toHaveClass('flex-wrap');
    expect(result).toHaveClass('min-w-0');
    expect(result).not.toHaveClass('shrink-0');
});
