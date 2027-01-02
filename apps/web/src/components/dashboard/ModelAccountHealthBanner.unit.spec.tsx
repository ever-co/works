import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import type { ModelAccountView } from '@ever-works/contracts';
import en from '../../../messages/en.json';

const page = vi.hoisted(() => ({ pathname: '/works' }));
const list = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({ usePathname: () => page.pathname }));
vi.mock('@/i18n/navigation', () => ({
    usePathname: () => page.pathname,
    Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: auth }));
vi.mock('@/lib/api/model-accounts', () => ({ modelAccountsAPI: { list } }));

import { ModelAccountHealthBanner } from './ModelAccountHealthBanner';

const HOUR_MS = 60 * 60 * 1000;

function inHours(hours: number): string {
    return new Date(Date.now() + hours * HOUR_MS).toISOString();
}

function account(id: string, change: Partial<ModelAccountView> = {}): ModelAccountView {
    return {
        id,
        providerPluginId: 'provider-b',
        providerName: 'Provider B',
        label: `${id} key`,
        position: 1,
        health: 'working',
        enabled: true,
        credentialExpiresAt: null,
        lastUsedAt: null,
        lastCheckedAt: null,
        cooldownUntil: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        ...change,
    };
}

const REFUSED = account('Personal', { health: 'invalid' });
const EXPIRING = account('Overflow', { position: 2, credentialExpiresAt: inHours(50) });

function banner() {
    return (
        <NextIntlClientProvider locale="en" messages={en}>
            <ModelAccountHealthBanner />
        </NextIntlClientProvider>
    );
}

async function shownText(accounts: ModelAccountView[]) {
    list.mockResolvedValue({ accounts, canManage: true });
    render(banner());
    const line = await screen.findByTestId('model-account-banner');
    return line.textContent;
}

async function expectNothing() {
    await waitFor(() => expect(list).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.queryByTestId('model-account-banner')).toBeNull();
}

describe('ModelAccountHealthBanner', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        window.localStorage.clear();
        page.pathname = '/works';
        auth.mockResolvedValue({ id: 'user-1' });
    });

    it('announces an account that expires within three days', async () => {
        expect(await shownText([EXPIRING])).toContain('Overflow key expires in 2 days.');
        expect(screen.getByTestId('model-account-banner-link').getAttribute('href')).toBe(
            '/settings/models',
        );
    });

    it('names the account that takes over when one stopped working', async () => {
        const text = await shownText([REFUSED, account('Company', { position: 2 })]);
        expect(text).toContain('Personal key stopped working.');
        expect(text).toContain('Company key');
    });

    it('passes over an account that rests, as the calls do', async () => {
        const resting = account('Resting', { position: 2, cooldownUntil: inHours(1) });
        const text = await shownText([REFUSED, resting, account('Company', { position: 3 })]);
        expect(text).toContain('Calls to Provider B will use Company key instead.');
    });

    it('names an account that rests when it is the only one left, as the calls use it', async () => {
        const resting = account('Resting', { position: 2, cooldownUntil: inHours(1) });
        const text = await shownText([REFUSED, resting]);
        expect(text).toContain('Calls to Provider B will use Resting key instead.');
    });

    it('says what is left when no other account of the provider works', async () => {
        const elsewhere = account('Other', { providerPluginId: 'provider-a' });
        const text = await shownText([REFUSED, elsewhere]);
        expect(text).toContain('No other account for Provider B works.');
    });

    it('counts several broken accounts in one line, before the ones that only expire', async () => {
        const expired = account('Old', { position: 3, credentialExpiresAt: inHours(-1) });
        expect(await shownText([REFUSED, EXPIRING, expired])).toContain(
            '2 provider accounts need attention.',
        );
        expect(screen.getAllByTestId('model-account-banner')).toHaveLength(1);
    });

    it('stays closed for this problem and comes back when the problem changes', async () => {
        await shownText([REFUSED, account('Company', { position: 2 })]);
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
        expect(screen.queryByTestId('model-account-banner')).toBeNull();
        cleanup();

        const expired = account('Company', { position: 2, credentialExpiresAt: inHours(-1) });
        list.mockResolvedValue({ accounts: [REFUSED, expired], canManage: true });
        render(banner());
        expect(await screen.findByTestId('model-account-banner')).toBeTruthy();
    });

    it('announces the same account again when it breaks after it was repaired', async () => {
        await shownText([REFUSED]);
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
        cleanup();

        list.mockResolvedValue({ accounts: [account('Personal')], canManage: true });
        render(banner());
        await expectNothing();
        cleanup();

        expect(await shownText([REFUSED])).toContain('Personal key stopped working.');
    });

    it.each([
        ['every account works', { accounts: [account('Company')], canManage: true }],
        ['the reader may not change the accounts', { accounts: [REFUSED], canManage: false }],
        [
            'the broken account is paused',
            { accounts: [{ ...REFUSED, enabled: false }], canManage: true },
        ],
    ])('shows nothing when %s', async (_, answer) => {
        list.mockResolvedValue(answer);
        render(banner());
        await expectNothing();
    });

    it('shows nothing when the accounts could not be read', async () => {
        list.mockRejectedValue(new Error('not reachable'));
        render(banner());
        await expectNothing();
    });

    it('is left out on Settings, Models and reads the accounts again afterwards', async () => {
        page.pathname = '/settings/models';
        list.mockResolvedValue({ accounts: [REFUSED], canManage: true });
        const { rerender } = render(banner());
        expect(list).not.toHaveBeenCalled();

        page.pathname = '/works';
        rerender(banner());
        expect(await screen.findByTestId('model-account-banner')).toBeTruthy();
    });
});
