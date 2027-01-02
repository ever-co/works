import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountSession } from '@/lib/api/account-sessions';

const mocks = vi.hoisted(() => ({
    signOutOnePlace: vi.fn(),
    signOutOtherPlaces: vi.fn(),
    toastSuccess: vi.fn(),
    refresh: vi.fn(),
}));

vi.mock('next-intl', async () => {
    const { enUseTranslations } = await import('@/lib/auth/__tests__/en-messages');
    return { useTranslations: enUseTranslations };
});
vi.mock('sonner', () => ({ toast: { success: mocks.toastSuccess, error: vi.fn() } }));
vi.mock('@/app/actions/account-sessions', () => ({
    signOutOnePlace: mocks.signOutOnePlace,
    signOutOtherPlaces: mocks.signOutOtherPlaces,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: mocks.refresh }),
}));
vi.mock('@/components/ui/show-datetime', () => ({
    SHORT_DATE: {},
    useDateTimeText: () => () => 'Dec 22, 2026',
    useRelativeTimeText: () => () => '2 hours ago',
}));

import { SignedInPlacesCard } from './SignedInPlacesCard';

const LAPTOP: AccountSession = {
    id: 'laptop',
    browser: 'Firefox',
    system: 'Windows',
    signedInAt: '2026-12-22T09:00:00.000Z',
    lastUsedAt: '2026-12-28T09:00:00.000Z',
    current: true,
};
const PHONE: AccountSession = {
    ...LAPTOP,
    id: 'phone',
    browser: 'Safari',
    system: 'iPhone',
    current: false,
};
const SCRIPT: AccountSession = {
    ...LAPTOP,
    id: 'script',
    browser: null,
    system: null,
    current: false,
};

function renderCard(items: AccountSession[], total = items.length) {
    return render(<SignedInPlacesCard sessions={{ items, total }} />);
}

function placeOf(name: string): HTMLElement {
    const place = screen
        .getAllByTestId('signed-in-place')
        .find((row) => within(row).queryByText(name) !== null);
    if (!place) throw new Error(`No row for ${name}`);
    return place;
}

function confirmWith(label: string) {
    const question = screen.getByRole('dialog');
    fireEvent.click(within(question).getByRole('button', { name: label }));
}

describe('SignedInPlacesCard', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.signOutOnePlace.mockResolvedValue({ success: true });
        mocks.signOutOtherPlaces.mockResolvedValue({ success: true });
    });
    afterEach(cleanup);

    it('names every place and offers no sign-out for this device', () => {
        renderCard([LAPTOP, PHONE, SCRIPT]);

        const laptop = placeOf('Firefox on Windows');
        expect(within(laptop).getByText('This device')).toBeInTheDocument();
        expect(within(laptop).queryByRole('button')).toBeNull();

        const phone = placeOf('Safari on iPhone');
        expect(within(phone).getByText('Signed in on Dec 22, 2026')).toBeInTheDocument();
        expect(within(phone).getByText('Last used 2 hours ago')).toBeInTheDocument();
        expect(within(phone).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();

        expect(placeOf('Unknown browser or app')).toBeInTheDocument();
    });

    it('signs out the lost phone after one question and takes it off the list', async () => {
        renderCard([LAPTOP, PHONE, SCRIPT]);

        fireEvent.click(within(placeOf('Safari on iPhone')).getByRole('button'));
        expect(mocks.signOutOnePlace).not.toHaveBeenCalled();
        // "This device" is what the list calls the one in the person's hands.
        const question = screen.getByRole('dialog', { name: 'Sign out Safari on iPhone?' });
        expect(question).not.toHaveTextContent(/this device/i);
        confirmWith('Sign out');

        await waitFor(() => expect(screen.queryByText('Safari on iPhone')).toBeNull());
        expect(mocks.signOutOnePlace).toHaveBeenCalledWith('phone');
        expect(mocks.signOutOtherPlaces).not.toHaveBeenCalled();
        expect(placeOf('Unknown browser or app')).toBeInTheDocument();
    });

    it('signs out everywhere else and keeps this device', async () => {
        renderCard([LAPTOP, PHONE, SCRIPT]);

        fireEvent.click(screen.getByRole('button', { name: 'Sign out everywhere else' }));
        confirmWith('Sign out everywhere else');

        await waitFor(() => expect(screen.getAllByTestId('signed-in-place')).toHaveLength(1));
        expect(mocks.signOutOtherPlaces).toHaveBeenCalledOnce();
        expect(screen.getByText('You are not signed in anywhere else.')).toBeInTheDocument();
    });

    it('keeps the question open and the place listed when signing out failed', async () => {
        mocks.signOutOnePlace.mockResolvedValue({ success: false, error: 'It did not work.' });
        renderCard([LAPTOP, PHONE]);

        fireEvent.click(within(placeOf('Safari on iPhone')).getByRole('button'));
        confirmWith('Sign out');

        expect(await screen.findByText('It did not work.')).toBeInTheDocument();
        expect(screen.getByText('Safari on iPhone')).toBeInTheDocument();
        expect(mocks.toastSuccess).not.toHaveBeenCalled();
    });

    it.each([
        ['one place', 'Sign out', mocks.signOutOnePlace],
        ['everywhere else', 'Sign out everywhere else', mocks.signOutOtherPlaces],
    ])('keeps the page when the connection is lost: %s', async (_place, label, action) => {
        action.mockRejectedValue(new TypeError('Failed to fetch'));
        renderCard([LAPTOP, PHONE]);

        fireEvent.click(screen.getByRole('button', { name: label }));
        confirmWith(label);

        const question = screen.getByRole('dialog');
        expect(await within(question).findByRole('alert')).toHaveTextContent(/try again/i);
        expect(screen.getByText('Safari on iPhone')).toBeInTheDocument();
    });

    it('says when there are more places than it lists', () => {
        renderCard([LAPTOP, PHONE], 120);

        expect(
            screen.getByText('The 2 used last are listed. 120 are open in all.'),
        ).toBeInTheDocument();
    });

    it('offers to load the list again when it could not be read', () => {
        render(<SignedInPlacesCard sessions={null} />);

        expect(screen.queryByText('You are not signed in anywhere else.')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

        expect(mocks.refresh).toHaveBeenCalledOnce();
    });
});
