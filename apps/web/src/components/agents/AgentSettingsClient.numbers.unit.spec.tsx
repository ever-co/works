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
    useFormatter: () => ({ number: (value: number, { unit }: { unit: string }) => value + unit }),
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

    describe('the time limit of a run', () => {
        const defaults = { scheduledSeconds: 1800, taskSeconds: 3600 };

        async function saveWith(ownSeconds: number | null, typed: string | null) {
            page.locale = 'en';
            const agent = {
                ...AGENT,
                maxRunDurationSeconds: ownSeconds,
                runTimeLimitDefaults: defaults,
            };
            render(<AgentSettingsClient agent={agent} />);
            const field = screen.getByLabelText('timeLimit');
            if (typed !== null) await userEvent.clear(field);
            if (typed) await userEvent.type(field, typed);
            await userEvent.click(screen.getByRole('button', { name: 'save' }));
            await waitFor(() => expect(updateAgentAction).toHaveBeenCalledTimes(1));
            return updateAgentAction.mock.calls[0][1];
        }

        it.each([
            [null, '120', 7200],
            [7200, '', null],
            [7200, '500', 14_400],
        ])('own limit %s, typed "%s", saves %s', async (own, typed, saved) => {
            await expect(saveWith(own, typed)).resolves.toMatchObject({
                maxRunDurationSeconds: saved,
            });
        });

        it('is left out of a save that does not change it', async () => {
            await expect(saveWith(7200, null)).resolves.not.toHaveProperty('maxRunDurationSeconds');
        });

        it('is not shown when the server has no such limit', () => {
            render(<AgentSettingsClient agent={AGENT} />);

            expect(screen.queryByLabelText('timeLimit')).toBeNull();
        });
    });
});
