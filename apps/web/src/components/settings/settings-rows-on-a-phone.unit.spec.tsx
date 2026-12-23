import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/actions/settings', () => ({
    updateProfile: vi.fn(),
    resendVerificationEmail: vi.fn(),
}));
vi.mock('@/app/actions/account-deletion', () => ({
    deleteMyAccount: vi.fn(),
    getMyAccountDeletionPreview: vi.fn(),
}));
vi.mock('@/app/actions/repo-connections', () => ({}));
vi.mock('@/components/ui/show-datetime', () => ({
    SHORT_DATE: {},
    useDateTimeText: () => () => '',
}));
vi.mock('@/components/organizations/CreateFirstOrgBanner', () => ({
    CreateFirstOrgBanner: () => null,
}));
vi.mock('./TimeZoneSetting', () => ({ TimeZoneSetting: () => null }));

import { DangerZone } from './DangerZone';
import { ProfileSettings } from './ProfileSettings';
import { RepositoriesSettings } from './RepositoriesSettings';

/** The text keeps 15rem, and its row wraps: the button goes under it when both do not fit. */
function expectRoomForTheText(text: Element | null | undefined) {
    expect(text).toHaveClass('min-w-0', 'flex-1', 'basis-60');
    expect(text?.parentElement).toHaveClass('flex-wrap');
}

describe('settings rows with a text and a button on a phone', () => {
    it('keeps the text of Repositories readable', () => {
        render(<RepositoriesSettings repos={[]} installations={[]} />);
        expectRoomForTheText(screen.getByRole('heading', { name: 'title' }).parentElement);
    });

    it('keeps the note about an unverified e-mail address readable', () => {
        render(
            <ProfileSettings
                user={{
                    id: 'u-1',
                    username: 'mara',
                    email: 'mara@example.com',
                    emailVerified: false,
                }}
            />,
        );
        const note = screen.getByText('emailVerification.title').parentElement?.parentElement;
        expectRoomForTheText(note);
    });

    it('keeps both texts of the Danger zone readable', () => {
        render(<DangerZone user={{ id: 'u-1', email: 'mara@example.com' }} />);
        expectRoomForTheText(screen.getByText('export.title').parentElement);
        expectRoomForTheText(screen.getByText('delete.title').parentElement);
    });
});
