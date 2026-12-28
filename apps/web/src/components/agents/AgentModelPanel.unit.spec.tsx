import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import type { ModelProviderView, ModelSelection } from '@ever-works/contracts';
import en from '../../../messages/en.json';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock('@/i18n/navigation', () => ({
    Link: (props: { href: string; target?: string; children: ReactNode }) => (
        <a href={props.href} target={props.target}>
            {props.children}
        </a>
    ),
    useRouter: () => router,
}));
vi.mock('@/app/actions/plugins', () => ({
    fetchModels: vi.fn(async () => ({ success: true, data: [] })),
}));

import { AgentModelPanel, type AgentModelPair } from './AgentModelPanel';

const texts = en.dashboard.agentsPage.settings.modelPanel;
const PROVIDERS = [
    { value: 'provider-a', label: 'Provider A' },
    { value: 'provider-b', label: 'Provider B' },
];
const WORKSPACE_MODEL: ModelSelection = { providerPluginId: 'provider-a', modelId: 'big-model' };
const FOLLOWS: AgentModelPair = { aiProviderId: '', modelId: '' };
const OWN: AgentModelPair = { aiProviderId: 'provider-b', modelId: 'fast-model' };

const changed = vi.fn();

interface ShownProps {
    stored: AgentModelPair;
    workspaceModel?: ModelSelection | null;
    belongsToWork?: boolean;
    modelProviders?: ModelProviderView[];
}

function Shown({ stored, workspaceModel, belongsToWork = false, modelProviders }: ShownProps) {
    const [pair, setPair] = useState(stored);
    const change = (next: AgentModelPair) => {
        changed(next);
        setPair(next);
    };
    return (
        <NextIntlClientProvider locale="en" messages={en}>
            <AgentModelPanel
                pair={pair}
                onChange={change}
                providers={PROVIDERS}
                workspaceModel={workspaceModel}
                belongsToWork={belongsToWork}
                modelProviders={modelProviders}
                canManageModels
            />
        </NextIntlClientProvider>
    );
}

const follow = () => screen.getByTestId<HTMLInputElement>('agent-model-follow');
const own = () => screen.getByTestId<HTMLInputElement>('agent-model-own');

describe('AgentModelPanel', () => {
    beforeEach(() => vi.clearAllMocks());

    it('names the model an Agent without its own choice gets from the workspace', () => {
        render(<Shown stored={FOLLOWS} workspaceModel={WORKSPACE_MODEL} />);
        expect(follow().checked).toBe(true);
        expect(screen.getByText('big-model from Provider A')).toBeTruthy();
        expect(screen.queryByTestId('agent-ai-provider')).toBeNull();
        expect(screen.queryByText(texts.inWork)).toBeNull();
    });

    it('warns when the AI provider the Agent uses has no key', () => {
        const withoutKey: ModelProviderView = {
            providerPluginId: 'provider-a',
            providerName: 'Provider A',
            credentialFields: [],
            acceptsAccounts: true,
            accountCount: 0,
            isUsable: false,
        };
        const shown = <Shown stored={OWN} workspaceModel={WORKSPACE_MODEL} />;
        const { rerender } = render(shown);
        expect(screen.queryByTestId('model-key-notice')).toBeNull();

        rerender(
            <Shown stored={OWN} workspaceModel={WORKSPACE_MODEL} modelProviders={[withoutKey]} />,
        );
        // Its own choice is another provider, the workspace's is the one without a key.
        expect(screen.queryByTestId('model-key-notice')).toBeNull();
        fireEvent.click(follow());
        expect(screen.getByTestId('model-key-notice').textContent).toContain('Provider A');

        // The form still holds changes nobody saved, so the link must not leave the page.
        const link = screen.getByRole('link', { name: 'Add a key (opens in a new tab)' });
        expect(link.getAttribute('href')).toBe('/settings/models?add=provider-a');
        expect(link.getAttribute('target')).toBe('_blank');
    });

    it('says that the provider decides when the workspace has no default', () => {
        render(<Shown stored={FOLLOWS} workspaceModel={null} belongsToWork />);
        expect(screen.getByText(texts.followNone)).toBeTruthy();
        expect(screen.getByText(texts.inWork)).toBeTruthy();
    });

    it.each([
        ['a provider and a model', OWN, 'fast-model'],
        ['a model alone', { aiProviderId: '', modelId: 'old-model' }, 'old-model'],
    ])('shows %s already stored as its own choice, unchanged', async (_, stored, model) => {
        render(<Shown stored={stored} workspaceModel={WORKSPACE_MODEL} />);
        expect(own().checked).toBe(true);
        const picker = await screen.findByRole('button', { name: model });
        expect(picker).toHaveProperty('disabled', false);
        expect(changed).not.toHaveBeenCalled();
    });

    it('goes back to the workspace default, and to the old choice again', async () => {
        render(<Shown stored={OWN} workspaceModel={WORKSPACE_MODEL} />);
        fireEvent.click(follow());
        expect(changed).toHaveBeenLastCalledWith(FOLLOWS);

        fireEvent.click(own());
        expect(changed).toHaveBeenLastCalledWith(OWN);
        expect(await screen.findByRole('button', { name: 'fast-model' })).toBeTruthy();
    });

    it('starts another provider without the model of the one before', () => {
        render(<Shown stored={OWN} workspaceModel={WORKSPACE_MODEL} />);
        fireEvent.click(screen.getByTestId('agent-ai-provider-trigger'));
        fireEvent.click(screen.getByRole('option', { name: 'Provider A' }));
        expect(changed).toHaveBeenLastCalledWith({ aiProviderId: 'provider-a', modelId: '' });
    });

    it('says that nothing is chosen yet', () => {
        render(<Shown stored={FOLLOWS} workspaceModel={WORKSPACE_MODEL} />);
        fireEvent.click(own());
        expect(screen.getByText(texts.nothingChosen)).toBeTruthy();
    });

    it('offers to read the default again and leaves the Agent as it is', () => {
        render(<Shown stored={OWN} />);
        expect(screen.getByRole('alert').textContent).toContain(texts.readError);
        fireEvent.click(screen.getByTestId('agent-model-retry'));
        expect(router.refresh).toHaveBeenCalled();
        expect(changed).not.toHaveBeenCalled();
        expect(own().checked).toBe(true);
    });
});
