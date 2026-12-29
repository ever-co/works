import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { toast } from 'sonner';
import type { ModelAccountView, ModelProviderView } from '@ever-works/contracts';
import en from '../../../../messages/en.json';

const actions = vi.hoisted(() => ({
    addModelAccountAction: vi.fn(),
    updateModelAccountAction: vi.fn(),
    replaceModelAccountKeyAction: vi.fn(),
    checkModelAccountAction: vi.fn(),
    reorderModelAccountsAction: vi.fn(),
    removeModelAccountAction: vi.fn(),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn() }));

vi.mock('@/app/actions/settings/model-accounts', () => actions);
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => router }));
vi.mock('sonner', () => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

import { ModelSettings } from './ModelSettings';

const PROVIDER: ModelProviderView = {
    providerPluginId: 'provider-a',
    providerName: 'Provider A',
    credentialFields: [{ key: 'apiKey', title: 'API key', description: null }],
    acceptsAccounts: true,
    accountCount: 2,
    isUsable: true,
};

const OTHER_PROVIDER: ModelProviderView = {
    ...PROVIDER,
    providerPluginId: 'provider-b',
    providerName: 'Provider B',
    accountCount: 0,
};

function account(overrides: Partial<ModelAccountView>): ModelAccountView {
    return {
        id: 'personal',
        providerPluginId: 'provider-a',
        providerName: 'Provider A',
        label: 'Personal key',
        position: 1,
        health: 'working',
        enabled: true,
        credentialExpiresAt: null,
        lastUsedAt: null,
        lastCheckedAt: null,
        cooldownUntil: null,
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
        ...overrides,
    };
}

const PERSONAL = account({});
const COMPANY = account({ id: 'company', label: 'Company key', position: 2 });

function show(
    accounts: ModelAccountView[],
    options: {
        canManage?: boolean;
        providers?: ModelProviderView[] | null;
        addForProvider?: string;
    } = {},
) {
    const { canManage = true, providers = [PROVIDER], addForProvider } = options;
    return render(
        <NextIntlClientProvider locale="en" messages={en}>
            <ModelSettings
                list={{ accounts, canManage }}
                providers={providers}
                addForProvider={addForProvider}
            />
        </NextIntlClientProvider>,
    );
}

async function chooseInMenu(name: string, item: string) {
    fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
    fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

const shownOrder = () =>
    screen.getAllByRole('listitem').map((row) => within(row).getByText(/ key$/i).textContent);

describe('ModelSettings', () => {
    beforeEach(() => vi.clearAllMocks());

    it('moves the company key to the front and sends the order it was looking at', async () => {
        const reordered = [
            { ...COMPANY, position: 1 },
            { ...PERSONAL, position: 2 },
        ];
        actions.reorderModelAccountsAction.mockResolvedValue({ success: true, data: reordered });
        show([PERSONAL, COMPANY]);
        expect(shownOrder()).toEqual(['Personal key', 'Company key']);

        await chooseInMenu('Company key', 'Move up');

        await waitFor(() => expect(shownOrder()).toEqual(['Company key', 'Personal key']));
        expect(actions.reorderModelAccountsAction).toHaveBeenCalledWith({
            providerPluginId: 'provider-a',
            orderedIds: ['company', 'personal'],
            expectedOrder: ['personal', 'company'],
        });
        const first = screen.getByTestId('model-account-company');
        expect(within(first).getByText('Used for the next call')).toBeInTheDocument();
    });

    it('shows the refused key and that the next account answers in its place', () => {
        show([account({ health: 'invalid' }), COMPANY]);

        const broken = screen.getByTestId('model-account-personal');
        expect(within(broken).getByText('Key refused')).toBeInTheDocument();
        expect(within(broken).queryByText('Used for the next call')).toBeNull();
        expect(within(broken).getByRole('button', { name: 'Replace key' })).toBeEnabled();
        const standIn = screen.getByTestId('model-account-company');
        expect(within(standIn).getByText('Used for the next call')).toBeInTheDocument();
    });

    it('keeps the dialog open with the reason when the provider refuses the key', async () => {
        actions.addModelAccountAction.mockResolvedValue({
            success: false,
            refusal: { message: 'raw', code: 'credential_rejected', limitScope: null },
        });
        show([PERSONAL]);
        fireEvent.click(screen.getByTestId('model-accounts-add-provider-a'));

        const key = await screen.findByLabelText('API key');
        expect(key).toHaveAttribute('type', 'password');
        fireEvent.change(screen.getByLabelText('Account name'), {
            target: { value: ' Company key ' },
        });
        fireEvent.change(key, { target: { value: 'sk-example' } });
        fireEvent.click(screen.getByTestId('model-account-submit'));

        const reason = await screen.findByRole('alert');
        expect(reason).toHaveTextContent("Provider A didn't accept this key");
        expect(actions.addModelAccountAction).toHaveBeenCalledWith({
            providerPluginId: 'provider-a',
            label: 'Company key',
            credentials: { apiKey: 'sk-example' },
            position: 'last',
        });
    });

    it('opens the dialog for the AI provider a link asked for, and clears the address', async () => {
        const other = { ...PROVIDER, providerPluginId: 'provider-b', providerName: 'Provider B' };
        show([PERSONAL], { providers: [PROVIDER, other], addForProvider: 'provider-b' });

        const title = 'Add an account for Provider B';
        expect(await screen.findByText(title)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(screen.queryByText(title)).toBeNull();
        expect(router.replace).toHaveBeenCalledWith('/settings/models', { scroll: false });
    });

    it('offers to save a key the provider could not check', async () => {
        const request = {
            providerPluginId: 'provider-a',
            label: 'Company key',
            credentials: { apiKey: 'sk-example' },
            position: 'last',
        };
        actions.addModelAccountAction
            .mockResolvedValueOnce({
                success: false,
                refusal: { message: 'raw', code: 'credential_not_checked', limitScope: null },
            })
            .mockResolvedValueOnce({ success: true, data: { ...COMPANY, health: 'unknown' } });
        show([PERSONAL]);
        fireEvent.click(screen.getByTestId('model-accounts-add-provider-a'));
        const name = await screen.findByLabelText('Account name');
        fireEvent.change(name, { target: { value: 'Company key' } });
        fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'sk-example' } });
        fireEvent.click(screen.getByTestId('model-account-submit'));

        const reason = await screen.findByRole('alert');
        expect(reason).toHaveTextContent("Provider A couldn't check this key right now");
        expect(await screen.findByRole('button', { name: 'Try again' })).toBeEnabled();
        fireEvent.click(screen.getByRole('button', { name: 'Save anyway' }));

        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith(
                "Company key is added. Its key isn't checked yet: Provider A is asked again later.",
            ),
        );
        expect(actions.addModelAccountAction).toHaveBeenNthCalledWith(1, request);
        expect(actions.addModelAccountAction).toHaveBeenNthCalledWith(2, {
            ...request,
            saveUnchecked: true,
        });
    });

    it('says which account takes over before one is removed', async () => {
        actions.removeModelAccountAction.mockResolvedValue({ success: true, data: null });
        show([PERSONAL, COMPANY]);

        await chooseInMenu('Personal key', 'Remove');

        expect(await screen.findByTestId('model-account-consequence')).toHaveTextContent(
            'Calls to Provider A will use Company key instead.',
        );
        fireEvent.click(screen.getByTestId('model-account-submit'));
        await waitFor(() => expect(shownOrder()).toEqual(['Company key']));
        expect(actions.removeModelAccountAction).toHaveBeenCalledWith('personal');
    });

    it('reads the list again when somebody else changed the order', async () => {
        actions.reorderModelAccountsAction.mockResolvedValue({
            success: false,
            refusal: { message: 'raw', code: 'stale_order', limitScope: null },
        });
        show([PERSONAL, COMPANY]);

        await chooseInMenu('Company key', 'Move up');

        await waitFor(() => expect(router.refresh).toHaveBeenCalled());
        expect(shownOrder()).toEqual(['Personal key', 'Company key']);
    });

    it('does not call a resumed account "in use" while its key is refused', async () => {
        const paused = account({ enabled: false, health: 'paused' });
        actions.updateModelAccountAction.mockResolvedValue({
            success: true,
            data: account({ health: 'invalid' }),
        });
        show([paused, COMPANY]);

        await chooseInMenu('Personal key', 'Resume');

        await waitFor(() =>
            expect(toast.warning).toHaveBeenCalledWith(
                'Provider A refused the key of Personal key. Replace the key to use this account again.',
            ),
        );
        expect(toast.success).not.toHaveBeenCalled();
        expect(actions.updateModelAccountAction).toHaveBeenCalledWith('personal', {
            enabled: true,
        });
    });

    it('lets a member look and change nothing', () => {
        show([PERSONAL, COMPANY], { canManage: false, providers: [PROVIDER, OTHER_PROVIDER] });

        expect(screen.getByTestId('model-accounts-read-only')).toBeInTheDocument();
        expect(screen.getByTestId('model-accounts-add')).toBeDisabled();
        expect(screen.getByTestId('model-accounts-add-provider-a')).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Actions for Company key' })).toBeDisabled();
    });

    it('leaves adding to the provider in the list when there is no other one', () => {
        show([PERSONAL, COMPANY]);

        expect(screen.getByTestId('model-accounts-add-provider-a')).toBeEnabled();
        expect(screen.getAllByRole('button', { name: /^Add/ })).toHaveLength(1);
    });

    it('offers a provider that has no account yet above the list', () => {
        show([PERSONAL, COMPANY], { providers: [PROVIDER, OTHER_PROVIDER] });

        fireEvent.click(screen.getByRole('button', { name: 'Add another provider' }));

        expect(screen.getByTestId('model-account-provider')).toHaveTextContent('Provider B');
    });

    it('stops at eight accounts for one provider and says so', () => {
        const eight = Array.from({ length: 8 }, (_, index) =>
            account({ id: `a${index}`, label: `No ${index} key`, position: index + 1 }),
        );
        show(eight);

        expect(screen.getByTestId('model-accounts-add-provider-a')).toBeDisabled();
        expect(
            screen.getByText(/Provider A has the most accounts it can have here: 8\./),
        ).toBeInTheDocument();
    });

    it('offers to try again when the accounts could not be read', () => {
        render(
            <NextIntlClientProvider locale="en" messages={en}>
                <ModelSettings list={null} providers={[PROVIDER]} />
            </NextIntlClientProvider>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(router.refresh).toHaveBeenCalled();
        expect(screen.queryByTestId('model-accounts-add')).toBeNull();
    });
});
