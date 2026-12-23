import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { FleetSessionView } from '@ever-works/contracts';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/lib/hooks/use-shortcut', () => ({ useShortcut: vi.fn() }));
vi.mock('@/app/actions/fleet-session-git', () => ({
    getSessionActionsAction: vi.fn(async () => new Promise(() => {})),
}));
vi.mock('./SessionActionSheet', () => ({ SessionActionSheet: () => null }));
vi.mock('./OpenPullRequestDialog', () => ({ OpenPullRequestDialog: () => null }));

import { SessionActionsMenu } from './SessionActionsMenu';

it('opens over the row of buttons on a phone, and from its own button on a wider screen', () => {
    const session = {
        id: 'session-1',
        provider: 'claude-code',
        state: 'running',
        git: null,
    } as unknown as FleetSessionView;

    render(
        <SessionActionsMenu
            session={session}
            nodeName="Studio desk"
            agentName={null}
            onSent={vi.fn()}
        />,
    );
    fireEvent.click(screen.getByTestId('fleet-session-actions-button'));

    const menu = screen.getByTestId('fleet-session-actions-menu');
    expect(menu).toHaveClass('inset-x-0', 'sm:end-auto', 'sm:w-80');
    expect(menu).not.toHaveClass('w-80');
    expect(menu.parentElement).toHaveClass('sm:relative');
    expect(menu.parentElement).not.toHaveClass('relative');
});
