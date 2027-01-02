import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import type { ModelPolicyView, ModelProviderView, ModelSelection } from '@ever-works/contracts';
import en from '../../../../messages/en.json';

const save = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock('@/app/actions/settings/model-policies', () => ({
    saveWorkspaceDefaultModelAction: save,
}));
vi.mock('@/app/actions/plugins', () => ({
    fetchModels: vi.fn(async (pluginId: string) => ({
        success: true,
        data: [{ id: `${pluginId}-big`, name: `${pluginId}-big`, capabilities: {} }],
    })),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: (props: { href: string; children: ReactNode }) => (
        <a href={props.href}>{props.children}</a>
    ),
    useRouter: () => router,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ModelDefaultsPanel } from './ModelDefaultsPanel';

const texts = en.dashboard.settings.modelDefaults;

function provider(id: string, name: string): ModelProviderView {
    return {
        providerPluginId: id,
        providerName: name,
        credentialFields: [],
        acceptsAccounts: true,
        accountCount: 1,
        isUsable: true,
    };
}

const PROVIDERS = [provider('provider-a', 'Provider A'), provider('provider-b', 'Provider B')];

function policy(primaryModel: ModelSelection | null): ModelPolicyView {
    return {
        scopeType: 'workspace',
        scopeId: null,
        scopeVariant: null,
        primaryModel,
        fallbackModels: null,
        reasoningEffort: null,
        runTimeoutSeconds: null,
        attemptTimeoutSeconds: null,
        updatedAt: null,
    };
}

const STORED = policy({ providerPluginId: 'provider-a', modelId: 'provider-a-old' });

interface Shown {
    stored?: ModelPolicyView | null;
    canManage?: boolean;
    providers?: ModelProviderView[] | null;
}

function panel({ stored = STORED, canManage = true, providers = PROVIDERS }: Shown) {
    return (
        <NextIntlClientProvider locale="en" messages={en}>
            <ModelDefaultsPanel defaults={{ policy: stored, canManage }} providers={providers} />
        </NextIntlClientProvider>
    );
}

async function choose(providerName: string, modelId: string) {
    fireEvent.click(screen.getByTestId('model-choice-provider-trigger'));
    fireEvent.click(screen.getByRole('option', { name: providerName }));
    fireEvent.click(await screen.findByRole('button', { name: 'Select a model...' }));
    fireEvent.click(screen.getByRole('button', { name: modelId }));
}

describe('ModelDefaultsPanel', () => {
    beforeEach(() => vi.clearAllMocks());

    it('warns that the chosen AI provider has no key, and still saves', async () => {
        const withoutKey = {
            ...provider('provider-b', 'Provider B'),
            accountCount: 0,
            isUsable: false,
        };
        const chosen = { providerPluginId: 'provider-b', modelId: 'provider-b-big' };
        save.mockResolvedValue({ success: true, policy: policy(chosen) });
        render(panel({ providers: [PROVIDERS[0], withoutKey] }));
        expect(screen.queryByTestId('model-key-notice')).toBeNull();

        await choose('Provider B', 'provider-b-big');

        const notice = screen.getByTestId('model-key-notice');
        expect(notice.textContent).toContain('There is no key for Provider B.');
        const link = screen.getByRole('link', { name: texts.keyNotice.add });
        expect(link.getAttribute('href')).toBe('/settings/models?add=provider-b');
        fireEvent.click(screen.getByTestId('model-defaults-save'));
        await waitFor(() => expect(save).toHaveBeenCalledWith(chosen));
    });

    it('tells a member about keys that stopped working, without a link', () => {
        const refused = { ...provider('provider-a', 'Provider A'), isUsable: false };
        render(panel({ canManage: false, providers: [refused] }));
        const notice = screen.getByTestId('model-key-notice');
        expect(notice.textContent).toContain('No key for Provider A works at the moment.');
        expect(screen.queryByRole('link')).toBeNull();
    });

    it('says nothing when it is not known whether there is a key', () => {
        const unknown = { ...provider('provider-a', 'Provider A'), isUsable: null };
        render(panel({ providers: [unknown] }));
        expect(screen.queryByTestId('model-key-notice')).toBeNull();
    });

    it('says that nothing is set, then saves the provider and the model together', async () => {
        const chosen = { providerPluginId: 'provider-b', modelId: 'provider-b-big' };
        save.mockResolvedValue({ success: true, policy: policy(chosen) });
        render(panel({ stored: null }));
        expect(screen.getByText(texts.none)).toBeTruthy();
        expect(screen.queryByTestId('model-defaults-clear')).toBeNull();

        await choose('Provider B', 'provider-b-big');
        fireEvent.click(screen.getByTestId('model-defaults-save'));

        await waitFor(() => expect(save).toHaveBeenCalledWith(chosen));
        await waitFor(() => expect(screen.queryByText(texts.none)).toBeNull());
    });

    it('cannot save another provider before one of its models is chosen', () => {
        render(panel({}));
        fireEvent.click(screen.getByTestId('model-choice-provider-trigger'));
        fireEvent.click(screen.getByRole('option', { name: 'Provider B' }));

        expect(screen.getByText(texts.modelNeeded)).toBeTruthy();
        expect(screen.getByTestId('model-defaults-save')).toHaveProperty('disabled', true);
    });

    it("goes back to the providers' own settings", async () => {
        save.mockResolvedValue({ success: true, policy: policy(null) });
        render(panel({}));
        const clear = screen.getByTestId('model-defaults-clear');
        // The label is wider than a phone in some languages.
        expect(clear.className).toContain('whitespace-normal');
        expect(clear.className).not.toContain('whitespace-nowrap');
        fireEvent.click(clear);

        expect(await screen.findByText(texts.none)).toBeTruthy();
        expect(save).toHaveBeenCalledWith(null);
    });

    it('keeps the choice when it could not be saved, and when the page is read again', async () => {
        save.mockRejectedValue(new Error('connection lost'));
        const { rerender } = render(panel({ stored: null }));
        await choose('Provider B', 'provider-b-big');
        fireEvent.click(screen.getByTestId('model-defaults-save'));

        expect((await screen.findByRole('alert')).textContent).toBe(texts.errors.generic);
        rerender(panel({ stored: policy(null) }));
        expect(screen.getByRole('button', { name: 'provider-b-big' })).toBeTruthy();
    });

    it('marks a model the provider does not list', () => {
        render(panel({ stored: policy({ ...STORED.primaryModel!, unverified: true }) }));
        expect(screen.getByTestId('model-defaults-unverified').textContent).toContain(
            'provider-a-old',
        );
    });

    it('shows the values without controls to somebody who may only read', () => {
        render(panel({ canManage: false }));
        expect(screen.getByTestId('model-defaults-current').textContent).toContain('Provider A');
        expect(screen.getByText(texts.readOnly)).toBeTruthy();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('offers to try again instead of an empty form when the default could not be read', () => {
        render(
            <NextIntlClientProvider locale="en" messages={en}>
                <ModelDefaultsPanel defaults={null} providers={PROVIDERS} />
            </NextIntlClientProvider>,
        );
        expect(screen.queryByTestId('model-defaults-save')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: texts.retry }));
        expect(router.refresh).toHaveBeenCalled();
    });
});
