import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@/lib/auth';
import { DashboardHeader } from './DashboardHeader';

/**
 * On a phone the buttons of the header left the Work switcher room for one letter of the name.
 * The gaps between them are smaller there, and every button stays.
 */

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/theme-toggle', () => ({ ThemeToggle: () => <button>theme</button> }));
vi.mock('./NotificationDropdown', () => ({ NotificationDropdown: () => <button>bell</button> }));
vi.mock('./WhatsNewButton', () => ({ WhatsNewButton: () => <button>news</button> }));
vi.mock('./WorkSwitcher', () => ({ WorkSwitcher: () => <input aria-label="switcher" /> }));
vi.mock('@/components/command-palette/CommandPaletteTrigger', () => ({
    CommandPaletteTrigger: ({ className }: { className?: string }) => (
        <button className={className}>search</button>
    ),
}));
vi.mock('@/components/app-launcher/AppLauncherButton', () => ({
    AppLauncherButton: () => <button>apps</button>,
}));
vi.mock('@/components/app-launcher/SidebarAppLauncher', () => ({
    useShowsHeaderAppLauncher: () => false,
}));

const user = { id: 'user-1', email: 'marie@example.com' } as unknown as AuthUser;

describe('DashboardHeader on a phone', () => {
    afterEach(cleanup);

    it('keeps the gaps small below @md and every button in place', () => {
        render(
            <DashboardHeader
                user={user}
                onMenuClick={vi.fn()}
                isSidebarOpen={false}
                onHelpClick={vi.fn()}
                whatsNew={{ unreadCount: 0, onOpen: vi.fn() }}
            />,
        );

        const switcherSide = screen.getByLabelText('switcher').parentElement;
        const buttonSide = screen.getByTestId('header-help-button').closest('.shrink-0');
        expect(switcherSide).toHaveClass('gap-1', '@md/main:gap-3');
        expect(buttonSide).toHaveClass('gap-2', '@md/main:gap-4');
        expect(screen.getByText('search')).toHaveClass('@md/main:mx-1');
        expect(screen.getByText('search')).not.toHaveClass('mx-1');

        expect(screen.getByLabelText('tooltips.openSidebar')).toBeInTheDocument();
        for (const name of ['news', 'bell', 'theme']) {
            expect(buttonSide).toContainElement(screen.getByText(name));
        }
    });
});
