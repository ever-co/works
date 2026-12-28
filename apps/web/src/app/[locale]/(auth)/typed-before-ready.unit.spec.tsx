import type { ReactElement } from 'react';
import { act, cleanup, fireEvent } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({
    register: vi.fn(),
    login: vi.fn(),
    issueMagicLink: vi.fn(),
    forgotPassword: vi.fn(),
    resetPassword: vi.fn(),
    requestVerificationEmail: vi.fn(),
    connectProvider: vi.fn(),
}));
const deletion = vi.hoisted(() => ({ request: vi.fn() }));
const everId = vi.hoisted(() => ({ confirmEverIdSignUp: vi.fn(), cancelEverIdSignUp: vi.fn() }));
const provision = vi.hoisted(() => ({
    confirmProvisionCompany: vi.fn(),
    declineProvision: vi.fn(),
}));
const address = vi.hoisted(() => ({ search: '' }));

vi.mock('@/app/actions/auth', () => actions);
vi.mock('@/app/actions/ever-id', () => everId);
vi.mock('@/app/actions/ever-connect-provision', () => provision);
vi.mock('@/lib/account-deletion-client', () => ({ accountDeletionClient: deletion }));
vi.mock('next-intl', () => {
    const text = (key: string) => key;
    const translate = Object.assign(text, { rich: text });
    return { useTranslations: () => translate };
});
vi.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(address.search),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/components/theme-toggle', () => ({ ThemeToggle: () => null }));

import { EverIdCreateAccountClient } from './auth/ever-id/create-account/create-account-client';
import { DeleteAccountRequestForm } from './delete-account/delete-account-request-form';
import type { ProvisionSummary } from '@/lib/api/ever-connect-provision';
import { ProvisionConfirmClient } from './ever-connect/provision/confirm/provision-confirm-client';
import ForgotPasswordForm from './forgot-password/forgot-password-form';
import { LoginClient } from './login/login-client';
import RegisterForm from './register/register-form';
import ResendVerificationForm from './resend-verification/resend-verification-form';
import ResetPasswordForm from './reset-password/reset-password-form';

const EMAIL = 'marie@example.com';
const PASSWORD = 'correct-horse-1';
const MARIE = { name: 'Marie', email: EMAIL };
const TERMS = [{ documentId: 'tos:default', version: '1', sha256: 'a', locale: 'en', url: '/tos' }];
const COMPANY: ProvisionSummary = {
    jti: 'request-1',
    display: {
        handle: 'marie-bakery',
        displayName: 'Marie Bakery',
        legalName: null,
        country: null,
        staffTemplateSlug: null,
        firstMission: { title: 'Open the shop', goal: 'Sell bread online' },
    },
    capabilities: { provisionHandoff: true, provisionCompany: true },
    existing: null,
    returnTo: 'https://ever.example.com/back',
    expiresAt: '2027-01-01T00:00:00.000Z',
};
const TEMPLATES = [{ slug: 'shop', name: 'Shop' }];

let container: HTMLElement;
let root: Root | undefined;

const field = (name: string) => container.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const submitButton = () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!;

/** The page as the server sends it, before React has taken it over. */
function showServerPage(page: ReactElement) {
    container.innerHTML = renderToString(page);
}

/** What a person or a password manager does to a field React does not know yet. */
function typeEarly(texts: Record<string, string>) {
    for (const [name, text] of Object.entries(texts)) field(name).value = text;
}

async function becomeReady(page: ReactElement) {
    await act(async () => {
        root = hydrateRoot(container, page);
    });
}

async function pressSubmit() {
    await act(async () => fireEvent.click(submitButton()));
}

describe('what is typed before the page is ready', () => {
    beforeEach(() => {
        address.search = '';
        container = document.body.appendChild(document.createElement('div'));
    });
    afterEach(async () => {
        await act(async () => root?.unmount());
        container.remove();
        cleanup();
        vi.clearAllMocks();
    });

    it('creates the account from it, and not before the page is ready', async () => {
        const page = <RegisterForm availableSocialProviders={[]} termsDocuments={TERMS} />;
        showServerPage(page);
        expect(submitButton().disabled).toBe(true);
        typeEarly({ name: 'Marie', email: EMAIL, password: PASSWORD, confirmPassword: PASSWORD });
        field('terms').checked = true;

        await becomeReady(page);
        await pressSubmit();

        const [name, email, password] = actions.register.mock.calls[0];
        expect([name, email, password]).toEqual(['Marie', EMAIL, PASSWORD]);
    });

    it('keeps it when the next field is filled in afterwards', async () => {
        const page = <RegisterForm availableSocialProviders={[]} termsDocuments={TERMS} />;
        showServerPage(page);
        typeEarly({ name: 'Marie' });

        await becomeReady(page);
        fireEvent.change(field('email'), { target: { value: EMAIL } });

        expect(field('name').value).toBe('Marie');
    });

    it('signs in with it, and not before the page is ready', async () => {
        const page = <LoginClient availableSocialProviders={[]} magicLinkEnabled />;
        showServerPage(page);
        expect(submitButton().disabled).toBe(true);
        typeEarly({ email: EMAIL, password: PASSWORD });

        await becomeReady(page);
        await pressSubmit();

        expect(actions.login).toHaveBeenCalledWith(EMAIL, PASSWORD, null);
    });

    it('sends the sign-in link to it', async () => {
        address.search = 'tab=magic-link';
        actions.issueMagicLink.mockResolvedValue({ success: true });
        const page = <LoginClient availableSocialProviders={[]} magicLinkEnabled />;
        showServerPage(page);
        expect(submitButton().disabled).toBe(true);
        typeEarly({ email: EMAIL });

        await becomeReady(page);
        await pressSubmit();

        expect(actions.issueMagicLink).toHaveBeenCalledWith(EMAIL);
    });

    it.each([
        ['a forgotten password', <ForgotPasswordForm key="forgot" />],
        ['a new confirmation e-mail', <ResendVerificationForm key="resend" />],
        ['the end of an account', <DeleteAccountRequestForm key="delete" />],
    ])('unlocks the button for %s', async (_what, page) => {
        showServerPage(page);
        typeEarly({ email: EMAIL });

        await becomeReady(page);

        expect(submitButton().disabled).toBe(false);
    });

    it('creates the Ever ID account with the terms agreed to, and not before the page is ready', async () => {
        const page = <EverIdCreateAccountClient identity={MARIE} termsDocuments={TERMS} />;
        showServerPage(page);
        expect(submitButton().disabled).toBe(true);
        field('terms').checked = true;

        await becomeReady(page);
        await pressSubmit();

        expect(field('terms').checked).toBe(true);
        expect(everId.confirmEverIdSignUp.mock.calls).toEqual([
            [[{ documentId: 'tos:default', version: '1', sha256: 'a', locale: 'en' }]],
        ]);
    });

    it('creates no Ever ID account when nobody agreed to the terms', async () => {
        const page = <EverIdCreateAccountClient identity={MARIE} termsDocuments={TERMS} />;
        showServerPage(page);

        await becomeReady(page);
        await pressSubmit();

        expect(everId.confirmEverIdSignUp).not.toHaveBeenCalled();
    });

    it('creates the company from it, and not before the page is ready', async () => {
        provision.confirmProvisionCompany.mockResolvedValue({ success: false, failure: 'failed' });
        const page = <ProvisionConfirmClient summary={COMPANY} templates={TEMPLATES} />;
        showServerPage(page);
        expect(submitButton().disabled).toBe(true);
        typeEarly({
            name: 'Marie and Sons',
            legalName: 'Marie and Sons Ltd',
            template: 'shop',
            missionTitle: 'Open two shops',
        });

        await becomeReady(page);
        await pressSubmit();

        expect(provision.confirmProvisionCompany.mock.calls[0][0]).toEqual({
            name: 'Marie and Sons',
            legalName: 'Marie and Sons Ltd',
            staffTemplateSlug: 'shop',
            firstMission: { title: 'Open two shops', goal: 'Sell bread online' },
        });
    });

    it('shows the goal that was handed over, and says that its editor is loading', () => {
        showServerPage(<ProvisionConfirmClient summary={COMPANY} templates={TEMPLATES} />);

        const goal = container.querySelector('[data-testid="provision-mission-goal-pending"]');

        expect(goal?.textContent).toContain('Sell bread online');
        expect(goal?.textContent).toContain('loading');
    });

    it('unlocks the button for a new password', async () => {
        address.search = 'token=t-1';
        const page = <ResetPasswordForm />;
        showServerPage(page);
        typeEarly({ password: PASSWORD, confirmPassword: PASSWORD });

        await becomeReady(page);

        expect(submitButton().disabled).toBe(false);
    });
});
