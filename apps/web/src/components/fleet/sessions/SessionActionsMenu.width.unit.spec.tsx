import { afterEach, expect, it, vi } from 'vitest';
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

const session = {
    id: 'session-1',
    provider: 'claude-code',
    state: 'running',
    git: null,
} as unknown as FleetSessionView;

/** The row of buttons starts at 0; the Actions button is 90px wide. */
function placeButton({ rowWidth, buttonLeft }: { rowWidth: number; buttonLeft: number }) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
    ) {
        const isRow = this.dataset.testid === 'row';
        const left = isRow ? 0 : buttonLeft;
        const right = isRow ? rowWidth : buttonLeft + 90;
        return { left, right } as DOMRect;
    });
}

function openMenu({
    rowWidth,
    buttonLeft,
    dir = 'ltr',
}: {
    rowWidth: number;
    buttonLeft: number;
    dir?: 'ltr' | 'rtl';
}) {
    placeButton({ rowWidth, buttonLeft });
    render(
        <div data-testid="row" style={{ direction: dir }}>
            <SessionActionsMenu
                session={session}
                nodeName="Studio desk"
                agentName={null}
                onSent={vi.fn()}
            />
        </div>,
    );
    fireEvent.click(screen.getByTestId('fleet-session-actions-button'));
    return screen.getByTestId('fleet-session-actions-menu');
}

afterEach(() => vi.restoreAllMocks());

it('opens over the row of buttons on a phone, and from its own button on a wider screen', () => {
    const menu = openMenu({ rowWidth: 900, buttonLeft: 200 });

    expect(menu).toHaveClass('inset-x-0', 'sm:end-auto', 'sm:w-80');
    expect(menu).not.toHaveClass('w-80');
    expect(menu.parentElement).toHaveClass('sm:relative');
    expect(menu.parentElement).not.toHaveClass('relative');
});

it.each([
    { where: 'left to right', dir: 'ltr' as const, buttonLeft: 110 },
    { where: 'right to left', dir: 'rtl' as const, buttonLeft: 180 },
])(
    'takes the width of the row when a docked chat leaves no room beside it, $where',
    ({ dir, buttonLeft }) => {
        const menu = openMenu({ rowWidth: 380, buttonLeft, dir });

        expect(menu).toHaveClass('inset-x-0');
        expect(menu).not.toHaveClass('sm:w-80');
        expect(menu.parentElement).not.toHaveClass('sm:relative');
    },
);

it('finds its place again when the window changes its size while the menu is open', () => {
    const menu = openMenu({ rowWidth: 700, buttonLeft: 200 });
    expect(menu).toHaveClass('sm:w-80');

    placeButton({ rowWidth: 380, buttonLeft: 110 });
    fireEvent(window, new Event('resize'));

    expect(menu).not.toHaveClass('sm:w-80');
    expect(menu.parentElement).not.toHaveClass('sm:relative');
});
