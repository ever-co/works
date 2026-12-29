import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const { openTab } = vi.hoisted(() => ({ openTab: vi.fn<() => string | null>() }));
vi.mock('next/navigation', () => ({ useSelectedLayoutSegment: openTab }));

import { AgentOverviewOnly } from './AgentOverviewOnly';

function PageOfTheOwner(): never {
    throw new Error('NEXT_NOT_FOUND');
}

it('shows the overview', () => {
    openTab.mockReturnValue(null);
    render(<AgentOverviewOnly>Overview</AgentOverviewOnly>);
    expect(screen.getByText('Overview')).toBeTruthy();
});

it('never opens a page behind a tab, which would end in "not found"', () => {
    openTab.mockReturnValue('settings');
    const { container } = render(
        <AgentOverviewOnly>
            <PageOfTheOwner />
        </AgentOverviewOnly>,
    );
    expect(container.textContent).toBe('');
});
