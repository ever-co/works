import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../../../messages/en.json';
import type { AppBuildsPullAccess } from '@/lib/works/app-builds.shared';

/** APW-05 FR-51: the pull token that expires within 14 days, or already has. */

const { saveMock } = vi.hoisted(() => ({ saveMock: vi.fn() }));

vi.mock('@/app/actions/dashboard/app-builds', () => ({
    setAppBuildPullTokenAction: saveMock,
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children, ...rest }: any) => (
        <a href={typeof href === 'string' ? href : ''} {...rest}>
            {children}
        </a>
    ),
}));

import { AppBuildPullTokenForm } from './AppBuildPullTokenForm';
import { AppBuildPullTokenNotice } from './AppBuildPullTokenNotice';

const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const DAY_MS = 86_400_000;

function withIntl(node: React.ReactNode) {
    return (
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            {node}
        </NextIntlClientProvider>
    );
}

function tokenExpiringIn(days: number): AppBuildsPullAccess {
    return {
        visibility: 'unknown',
        tokenSet: true,
        tokenExpiresAt: new Date(NOW + days * DAY_MS).toISOString(),
    };
}

const notice = () => screen.queryByTestId('app-build-pull-token-notice');

afterEach(() => {
    cleanup();
    saveMock.mockReset();
});

describe('AppBuildPullTokenNotice', () => {
    it('stays silent 15 days before, warns from 14 days before', () => {
        const view = render(
            withIntl(<AppBuildPullTokenNotice pullAccess={tokenExpiringIn(15)} now={NOW} />),
        );
        expect(notice()).toBeNull();

        view.rerender(
            withIntl(
                <AppBuildPullTokenNotice
                    pullAccess={tokenExpiringIn(14)}
                    now={NOW}
                    formHref="#form"
                />,
            ),
        );
        expect(notice()?.getAttribute('data-state')).toBe('expiringSoon');
        expect(notice()?.textContent).toContain(
            'The pull token expires on Dec 15, 2026. Add a new one before then.',
        );
        expect(screen.getByRole('link', { name: 'Add a new token' }).getAttribute('href')).toBe(
            '#form',
        );
    });

    it('says an expired token expired', () => {
        render(withIntl(<AppBuildPullTokenNotice pullAccess={tokenExpiringIn(-1)} now={NOW} />));
        expect(notice()?.getAttribute('data-state')).toBe('expired');
        expect(notice()?.textContent).toContain('The pull token expired on Nov 30, 2026.');
        expect(screen.queryByRole('link')).toBeNull();
    });

    it('shows nothing without a token, or for a token that never expires', () => {
        const none: AppBuildsPullAccess = { ...tokenExpiringIn(-1), tokenSet: false };
        const lasting: AppBuildsPullAccess = { ...tokenExpiringIn(1), tokenExpiresAt: null };
        for (const pullAccess of [null, none, lasting]) {
            const view = render(
                withIntl(<AppBuildPullTokenNotice pullAccess={pullAccess} now={NOW} />),
            );
            expect(notice()).toBeNull();
            view.unmount();
        }
    });
});

describe('AppBuildPullTokenForm', () => {
    const quietLine = 'Pull token saved. It expires on Nov 30, 2026.';

    it('replaces the quiet line with the warning until a new token is saved', async () => {
        saveMock.mockResolvedValue({
            success: true,
            data: { pullAccess: { ...tokenExpiringIn(60), visibility: 'private' } },
        });
        render(
            withIntl(
                <AppBuildPullTokenForm
                    workId="w1"
                    canEdit
                    pullAccess={tokenExpiringIn(-1)}
                    now={NOW}
                />,
            ),
        );
        expect(notice()?.getAttribute('data-state')).toBe('expired');
        expect(screen.queryByText(quietLine)).toBeNull();

        fireEvent.change(screen.getByTestId('app-build-pull-token-input'), {
            target: { value: 'placeholder-token' },
        });
        fireEvent.click(screen.getByTestId('app-build-pull-token-submit'));

        await waitFor(() => expect(notice()).toBeNull());
        expect(saveMock).toHaveBeenCalledWith('w1', 'placeholder-token');
        expect(
            screen.getAllByText('Pull token saved. It expires on Jan 30, 2027.').length,
        ).toBeGreaterThan(0);
    });
});
