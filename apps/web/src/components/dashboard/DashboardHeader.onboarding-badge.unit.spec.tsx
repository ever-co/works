import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@/lib/auth';
import { DashboardHeader } from './DashboardHeader';

/**
 * On a phone the buttons of the header left the onboarding badge too little room, and its end was
 * cut together with the button that closes it. It gets a line of its own there.
 */

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/theme-toggle', () => ({ ThemeToggle: () => <button>theme</button> }));
vi.mock('./NotificationDropdown', () => ({ NotificationDropdown: () => <button>bell</button> }));
vi.mock('./WhatsNewButton', () => ({ WhatsNewButton: () => <button>news</button> }));
vi.mock('./WorkSwitcher', () => ({ WorkSwitcher: () => <input aria-label="switcher" /> }));
vi.mock('@/components/command-palette/CommandPaletteTrigger', () => ({
    CommandPaletteTrigger: () => <button>search</button>,
}));
vi.mock('@/components/app-launcher/AppLauncherButton', () => ({ AppLauncherButton: () => null }));
vi.mock('@/components/app-launcher/SidebarAppLauncher', () => ({
    useShowsHeaderAppLauncher: () => false,
}));

const user = { id: 'user-1', email: 'marie@example.com' } as unknown as AuthUser;

function renderHeader(isOnboardingOpen: boolean) {
    const badge = { currentStep: 2, totalSteps: 7, onOpen: vi.fn(), onDismiss: vi.fn() };
    render(
        <DashboardHeader
            user={user}
            onMenuClick={vi.fn()}
            onHelpClick={vi.fn()}
            onboardingBadge={isOnboardingOpen ? badge : undefined}
        />,
    );
    return badge;
}

describe('DashboardHeader with the onboarding badge', () => {
    afterEach(cleanup);

    it('makes the header taller for the badge on a narrow page only', () => {
        renderHeader(true);

        expect(screen.getByRole('banner')).toHaveClass(
            'relative',
            'pb-10',
            '@min-[40rem]/main:pb-0',
        );
        expect(screen.getByTestId('header-onboarding-badge')).toHaveClass(
            'absolute',
            'bottom-2',
            '@min-[40rem]/main:static',
        );
    });

    it('leaves the header as it is once the onboarding is done', () => {
        renderHeader(false);

        expect(screen.getByRole('banner')).not.toHaveClass('pb-10');
        expect(screen.queryByTestId('header-onboarding-badge')).toBeNull();
    });

    it('keeps the badge between the switcher and the buttons for the keyboard', async () => {
        const badge = renderHeader(true);

        screen.getByLabelText('switcher').focus();
        await userEvent.tab();
        await userEvent.keyboard('{Enter}');
        expect(badge.onOpen).toHaveBeenCalledOnce();

        await userEvent.tab();
        expect(screen.getByRole('button', { name: 'onboarding.dismiss' })).toHaveFocus();
        await userEvent.tab();
        expect(screen.getByText('search')).toHaveFocus();
    });
});
