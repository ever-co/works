import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import type { Agent } from '@/lib/api/agents';

const updateAgentAction = vi.fn();
const page = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('next-intl', () => ({
    useLocale: () => page.locale,
    useTranslations: () => (key: string, values?: { fields?: string }) =>
        [key, values?.fields].filter(Boolean).join(' '),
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
    idleBehavior: 'propose',
    maxSkillContextTokens: 4000,
    pauseAfterFailures: 3,
    permissions: {},
} as unknown as Agent;

async function typeAndSave(locale: string, label: string, text: string) {
    page.locale = locale;
    render(<AgentSettingsClient agent={AGENT} />);
    const field = screen.getByLabelText(label);
    await userEvent.clear(field);
    if (text) await userEvent.type(field, text);
    await userEvent.click(screen.getByRole('button', { name: 'save' }));
    return field;
}

describe('AgentSettingsClient numbers', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        updateAgentAction.mockResolvedValue(AGENT);
    });

    it.each([
        ['de', '5.000', '5000', 5000],
        ['de', '5000', '5000', 5000],
        ['en', '5,000', '5000', 5000],
        ['fr', '5 000', '5000', 5000],
        ['en', '0', '0', 0],
    ])('on a %s page saves %s, shown as %s', async (locale, typed, shown, tokens) => {
        const field = await typeAndSave(locale, 'skillContextTokens', typed);

        await waitFor(() => expect(updateAgentAction).toHaveBeenCalledTimes(1));
        const saved = expect.objectContaining({
            maxSkillContextTokens: tokens,
            pauseAfterFailures: 3,
        });
        expect(updateAgentAction).toHaveBeenCalledWith('agent-1', saved);
        expect(field).toHaveDisplayValue(shown);
    });

    it.each([
        ['skillContextTokens', '1,5'],
        ['skillContextTokens', ''],
        ['pauseAfterFailures', '1,5'],
    ])('saves nothing and names %s for "%s"', async (label, typed) => {
        const field = await typeAndSave('de', label, typed);

        expect(updateAgentAction).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledWith(`wholeNumbersNeeded ${label}`);
        expect(field).toHaveDisplayValue(typed);
    });
});
