import React from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages, rawText } from '@/lib/__tests__/locale-messages';
import type { OrganizationResponse } from '@ever-works/contracts/api';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    usePathname: () => '/',
}));

const { openDashboard } = vi.hoisted(() => ({ openDashboard: vi.fn() }));
vi.mock('@/lib/workspace-navigation', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/workspace-navigation')>()),
    navigateToWorkspaceDashboard: openDashboard,
}));

import {
    __resetOrganizationsStoreForTests,
    __seedOrganizationsStoreForTests,
} from '@/lib/hooks/use-organizations';
import { CreateOrganizationModal } from './CreateOrganizationModal';
import { RegisterCompanyDialog } from './RegisterCompanyDialog';
import { UpgradeOrCreateDialog } from './UpgradeOrCreateDialog';

const ORGANIZATION: OrganizationResponse = {
    id: 'o-1',
    tenantId: 't-1',
    slug: 'nordlicht',
    legalName: null,
    displayName: 'Nordlicht',
    countryCode: null,
    registrationProvider: null,
    registrationStatus: null,
    linkedWorkId: null,
    vision: null,
    visionUpdatedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
};

const text = (key: string) => rawText('de', key);

function show(dialog: React.ReactElement) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {dialog}
        </NextIntlClientProvider>,
    );
}

function submitCreate() {
    show(<CreateOrganizationModal open onOpenChange={vi.fn()} />);
    const name = screen.getByPlaceholderText(text('organizations.create.namePlaceholder'));
    fireEvent.change(name, { target: { value: 'Nordlicht' } });
    fireEvent.click(screen.getByText(text('organizations.create.submit')));
}

function submitRegister() {
    show(<RegisterCompanyDialog open onOpenChange={vi.fn()} />);
    const name = screen.getByTestId('register-company-name');
    fireEvent.change(name, { target: { value: 'Nordlicht' } });
    fireEvent.click(screen.getByTestId('register-company-submit'));
}

function submitUpgrade() {
    show(<UpgradeOrCreateDialog open organization={ORGANIZATION} onClose={vi.fn()} />);
    fireEvent.click(screen.getByText(text('organizations.upgrade.confirm')));
}

const DIALOGS = [
    ['create', '/api/organizations', submitCreate],
    ['registerCompany', '/api/organizations/register-company', submitRegister],
    ['upgrade', '/api/organizations/o-1/upgrade-from-account', submitUpgrade],
] as const;

const SCOPE_PATH = '/api/users/me/scope';

function json(body: unknown, status: number): Response {
    return new Response(JSON.stringify(body), { status });
}

/** Answers the POST requests named here. Every other request finds one Organization or a free address. */
function answerPosts(answers: Record<string, () => Response>) {
    vi.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
        const path = String(url);
        const answer = answers[path];
        if (init?.method === 'POST' && answer) return answer();
        if (path.includes('/check-slug')) {
            return json({ available: true, normalized: ORGANIZATION.slug }, 200);
        }
        return json([ORGANIZATION], 200);
    });
}

beforeEach(() => {
    // With an Organization already there, the new one opens without the question about existing items.
    __resetOrganizationsStoreForTests();
    __seedOrganizationsStoreForTests({ data: [ORGANIZATION], isLoading: false, error: null });
    openDashboard.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe.each(DIALOGS)('the Organization dialog "%s"', (group, path, submit) => {
    it('says in the page language that the server failed', async () => {
        answerPosts({
            [path]: () => json({ statusCode: 500, message: 'Internal server error' }, 500),
        });
        submit();
        expect(
            await screen.findByText(text('api.errors.serverFailedToChange')),
        ).toBeInTheDocument();
    });

    it('says in the page language that no answer came', async () => {
        answerPosts({
            [path]: () => {
                throw new TypeError('Failed to fetch');
            },
        });
        submit();
        expect(await screen.findByText(text('api.errors.noAnswerToChange'))).toBeInTheDocument();
    });

    it('uses its own text in place of the English one of the web server', async () => {
        answerPosts({ [path]: () => json({ error: 'Invalid workspace scope' }, 400) });
        submit();
        expect(
            await screen.findByText(text(`organizations.${group}.errors.generic`)),
        ).toBeInTheDocument();
    });

    it('keeps the reason the API gives', async () => {
        answerPosts({ [path]: () => json({ message: 'Dieser Name ist gesperrt.' }, 422) });
        submit();
        expect(await screen.findByText('Dieser Name ist gesperrt.')).toBeInTheDocument();
    });
});

describe('an Organization that was created but could not be opened', () => {
    it.each([
        ['create', '/api/organizations', submitCreate],
        ['registerCompany', '/api/organizations/register-company', submitRegister],
    ] as const)('is not called a failure to create it (%s)', async (_group, path, submit) => {
        answerPosts({
            [path]: () => json(ORGANIZATION, 201),
            [SCOPE_PATH]: () => json({}, 503),
        });
        submit();
        expect(
            await screen.findByText(text('organizations.switcher.createdNotOpened')),
        ).toBeInTheDocument();
        expect(openDashboard).not.toHaveBeenCalled();
    });

    it.each([
        ['org-create-submit', '/api/organizations', submitCreate],
        ['register-company-submit', '/api/organizations/register-company', submitRegister],
    ] as const)('is not created again under the same name (%s)', async (button, path, submit) => {
        answerPosts({
            [path]: () => json(ORGANIZATION, 201),
            [SCOPE_PATH]: () => json({}, 503),
        });
        submit();
        await screen.findByText(text('organizations.switcher.createdNotOpened'));
        await waitFor(() => expect(screen.getByTestId(button)).toBeDisabled());

        fireEvent.change(screen.getByDisplayValue('Nordlicht'), {
            target: { value: 'Nordlicht Süd' },
        });

        await waitFor(() => expect(screen.getByTestId(button)).toBeEnabled());
    });
});

describe('the button that creates an Organization', () => {
    it('sends one request, however often it is pressed while that one runs', async () => {
        let finish = (_answer: Response) => {};
        const running = new Promise<Response>((resolve) => {
            finish = resolve;
        });
        const request = vi.spyOn(global, 'fetch').mockImplementation(async (_url, init) => {
            if (init?.method === 'POST') return running;
            return json([ORGANIZATION], 200);
        });
        const created = () => request.mock.calls.filter(([, init]) => init?.method === 'POST');
        submitCreate();
        const button = screen.getByTestId('org-create-submit');
        await waitFor(() => expect(button).toBeDisabled());

        fireEvent.click(button);
        expect(created()).toHaveLength(1);

        finish(json({ message: 'Dieser Name ist gesperrt.' }, 422));
        expect(await screen.findByText('Dieser Name ist gesperrt.')).toBeInTheDocument();
        await waitFor(() => expect(button).toBeEnabled());
    });
});
