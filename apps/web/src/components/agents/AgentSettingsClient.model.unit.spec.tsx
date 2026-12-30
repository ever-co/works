import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Agent } from '@/lib/api/agents';

/** The model panel only holds the choice: "Save settings" of the page is what stores it. */
const updateAgentAction = vi.fn();

vi.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: () => (key: string) => key,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
    Link: () => null,
}));
vi.mock('@/app/actions/agents', () => ({
    updateAgentAction: (...args: unknown[]) => updateAgentAction(...args),
}));
vi.mock('@/app/actions/dashboard/teams', () => ({}));
vi.mock('@/components/record-visibility', () => ({ RecordVisibilityPanel: () => null }));
vi.mock('@/components/markdown/MarkdownField', () => ({
    MarkdownField: () => null,
    isOverMarkdownLimit: () => false,
}));
vi.mock('@/components/agents/AgentScorecardCard', () => ({ AgentScorecardCard: () => null }));
vi.mock('@/components/agents/ArchiveAgentDialog', () => ({ ArchiveAgentDialog: () => null }));
vi.mock('@/components/agents/DeleteAgentDialog', () => ({ DeleteAgentDialog: () => null }));
vi.mock('@/components/policy/MergePolicyCard', () => ({ MergePolicyCard: () => null }));
vi.mock('@/components/plugins/form/PluginModelSelect', () => ({ PluginModelSelect: () => null }));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('@/components/ui/searchable-select', () => ({ SearchableSelect: () => null }));

import { AgentSettingsClient } from './AgentSettingsClient';

const AGENT = {
    id: 'agent-1',
    name: 'Researcher',
    slug: 'researcher',
    status: 'active',
    scope: 'tenant',
    aiProviderId: 'provider-b',
    modelId: 'fast-model',
    idleBehavior: 'propose',
    maxSkillContextTokens: 4000,
    pauseAfterFailures: 3,
    permissions: {},
} as unknown as Agent;

async function saveSettings() {
    await userEvent.click(screen.getByRole('button', { name: 'save' }));
    await waitFor(() => expect(updateAgentAction).toHaveBeenCalledTimes(1));
}

describe('AgentSettingsClient model', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        updateAgentAction.mockResolvedValue(AGENT);
    });

    it('keeps the stored provider and model when something else is saved', async () => {
        render(<AgentSettingsClient agent={AGENT} workspaceModel={null} />);
        await saveSettings();

        const kept = expect.objectContaining({ aiProviderId: 'provider-b', modelId: 'fast-model' });
        expect(updateAgentAction).toHaveBeenCalledWith('agent-1', kept);
    });

    it('clears both when the Agent goes back to the workspace default', async () => {
        render(<AgentSettingsClient agent={AGENT} workspaceModel={null} />);
        await userEvent.click(screen.getByTestId('agent-model-follow'));
        await saveSettings();

        const cleared = expect.objectContaining({ aiProviderId: null, modelId: null });
        expect(updateAgentAction).toHaveBeenCalledWith('agent-1', cleared);
    });
});
