import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { renderInEnglish } from '@/lib/__tests__/english-texts';
import { lostConnection, noAnswer, type } from '@/lib/__tests__/lost-connection';

const actions = vi.hoisted(() => ({
    register: vi.fn(),
    login: vi.fn(),
    issueMagicLink: vi.fn(),
    forgotPassword: vi.fn(),
    connectProvider: vi.fn(),
}));
const provision = vi.hoisted(() => ({
    confirmProvisionCompany: vi.fn(),
    declineProvision: vi.fn(),
}));

vi.mock('@/app/actions/auth', () => actions);
vi.mock('@/app/actions/ever-id', () => ({}));
vi.mock('@/app/actions/ever-connect-provision', () => provision);
vi.mock('next/navigation', async (importOriginal) => ({
    ...(await importOriginal<typeof import('next/navigation')>()),
    useSearchParams: () => new URLSearchParams(''),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/components/theme-toggle', () => ({ ThemeToggle: () => null }));

import type { ProvisionSummary } from '@/lib/api/ever-connect-provision';
import { ProvisionConfirmClient } from './ever-connect/provision/confirm/provision-confirm-client';
import ForgotPasswordForm from './forgot-password/forgot-password-form';
import { LoginClient } from './login/login-client';
import RegisterForm from './register/register-form';

const EMAIL = 'marie@example.com';
const PASSWORD = 'correct-horse-1';
const TERMS = [{ documentId: 'tos:default', version: '1', sha256: 'a', locale: 'en', url: '/tos' }];
const COMPANY: ProvisionSummary = {
    jti: 'request-1',
    display: {
        handle: 'marie-bakery',
        displayName: 'Marie Bakery',
        legalName: null,
        country: null,
        staffTemplateSlug: null,
        firstMission: null,
    },
    capabilities: { provisionHandoff: true, provisionCompany: true },
    existing: null,
    returnTo: 'https://ever.example.com/back',
    expiresAt: '2027-01-01T00:00:00.000Z',
};

const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;

function fill(texts: Record<string, string>) {
    for (const [name, text] of Object.entries(texts)) type(field(name), text);
}

async function submit() {
    const button = document.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => fireEvent.click(button));
}

describe('the forms before sign-in when the connection drops', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        for (const action of Object.values(actions)) action.mockRejectedValue(lostConnection());
        provision.confirmProvisionCompany.mockRejectedValue(lostConnection());
    });

    it('keeps the email address and the password of a sign-in', async () => {
        renderInEnglish(<LoginClient availableSocialProviders={[]} magicLinkEnabled={false} />);
        fill({ email: EMAIL, password: PASSWORD });
        await submit();

        expect(screen.getByText(noAnswer)).toBeInTheDocument();
        expect(field('email')).toHaveValue(EMAIL);
        expect(field('password')).toHaveValue(PASSWORD);
    });

    it('keeps everything of a new account', async () => {
        renderInEnglish(<RegisterForm availableSocialProviders={[]} termsDocuments={TERMS} />);
        fill({ name: 'Marie', email: EMAIL, password: PASSWORD, confirmPassword: PASSWORD });
        fireEvent.click(field('terms'));
        await submit();

        expect(screen.getByText(noAnswer)).toBeInTheDocument();
        expect(field('name')).toHaveValue('Marie');
        expect(field('terms')).toBeChecked();
    });

    it('does not say that a password email is on its way', async () => {
        renderInEnglish(<ForgotPasswordForm />);
        fill({ email: EMAIL });
        await submit();

        expect(screen.getByText(noAnswer)).toBeInTheDocument();
        expect(field('email')).toHaveValue(EMAIL);
    });

    it('creates the company with the same key at the second try', async () => {
        renderInEnglish(<ProvisionConfirmClient summary={COMPANY} />);
        fill({ name: 'Marie Bread' });
        await submit();
        expect(screen.getByRole('alert')).toHaveTextContent(noAnswer);
        await submit();

        const [first, second] = provision.confirmProvisionCompany.mock.calls;
        expect(second[0].name).toBe('Marie Bread');
        expect(second[1]).toBe(first[1]);
    });
});
