import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OAuthProvider } from '@/lib/api/enums';

const address = vi.hoisted(() => ({ search: '' }));

vi.mock('@/app/actions/auth', () => ({
    connectProvider: vi.fn(),
    issueMagicLink: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(address.search),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/components/theme-toggle', () => ({ ThemeToggle: () => null }));

import { LoginClient } from './login/login-client';
import RegisterForm from './register/register-form';

const PROVIDERS = [OAuthProvider.GITHUB];
const SIGN_IN = <LoginClient availableSocialProviders={PROVIDERS} magicLinkEnabled />;
const SIGN_UP = <RegisterForm availableSocialProviders={PROVIDERS} termsDocuments={[]} />;

function backgroundsOf(element: Element): string[] {
    return [...element.classList].filter((name) => /^(dark:)?bg-/.test(name)).sort();
}

function backgroundsBehind(element: Element): string[] {
    let behind = element.parentElement;
    while (behind && backgroundsOf(behind).length === 0) behind = behind.parentElement;
    return behind ? backgroundsOf(behind) : [];
}

describe('the words on the line between the form and the other ways in', () => {
    afterEach(cleanup);

    it.each([
        ['sign-in with a password', '', 'socialLogin.divider', SIGN_IN],
        ['sign-in with a link', 'tab=magic-link', 'socialLogin.divider', SIGN_IN],
        ['sign-up', '', 'socialSignUp.divider', SIGN_UP],
    ])('stand on the background of the page: %s', (_page, search, text, page) => {
        address.search = search;
        render(page);
        const words = screen.getByText(text);

        expect(backgroundsOf(words)).toHaveLength(2);
        expect(backgroundsOf(words)).toEqual(backgroundsBehind(words));
    });
});
