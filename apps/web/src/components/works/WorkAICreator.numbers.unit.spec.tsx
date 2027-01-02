import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
    Link: () => null,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const createWorkWithAI = vi.fn();
const getGlobalFormSchema = vi.fn();
vi.mock('@/app/actions/dashboard', () => ({
    createWorkWithAI: (...args: unknown[]) => createWorkWithAI(...args),
    checkWorkSlug: async (slug: string) => ({ available: true, slug }),
}));
vi.mock('@/app/actions/dashboard/generator-form', () => ({
    getGlobalFormSchema: () => getGlobalFormSchema(),
}));
// One stable object, so the schema effect does not re-run on every render.
const providerSelection = {
    providers: {},
    handleProviderChange: vi.fn(),
    buildSelectedProviders: () => ({}),
    getUnconfiguredProviders: () => [],
    syncResolvedPipeline: vi.fn(),
};
vi.mock('@/lib/hooks/use-provider-selection', () => ({
    useProviderSelection: () => providerSelection,
}));
// Sections that load their own data and play no part in the numbers.
vi.mock('./RepositoryOwnerCard', () => ({ RepositoryOwnerCard: () => null }));
vi.mock('./shared/ProviderSelectionSection', () => ({ ProviderSelectionSection: () => null }));
vi.mock('./shared/WorkTemplatePicker', () => ({ WorkTemplatePicker: () => null }));

import { WorkAICreator } from './WorkAICreator';

const SCHEMA = {
    pluginFields: [
        {
            name: 'budget',
            type: 'number',
            label: 'Budget',
            validation: { min: 1, max: 500, decimals: true },
            group: 'scope',
        },
        { name: 'items', type: 'number', label: 'Items', defaultValue: 50, group: 'scope' },
    ],
    pluginGroups: [{ name: 'scope', title: 'Scope', collapsible: true }],
    defaultValues: { items: 50 },
};
const TEXTS = localeMessages('de').dashboard.workCreation.ai;

async function typeInto(label: string, text: string) {
    const field = await screen.findByRole('textbox', { name: label });
    await userEvent.clear(field);
    if (text !== '') await userEvent.type(field, text);
}

const create = () => userEvent.click(screen.getByRole('button', { name: TEXTS.generateButton }));

describe('WorkAICreator: the numbers of the pipeline', () => {
    beforeEach(async () => {
        vi.clearAllMocks();
        createWorkWithAI.mockResolvedValue({ success: false });
        getGlobalFormSchema.mockResolvedValue({ success: true, data: SCHEMA });
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <WorkAICreator websiteTemplates={[]} initialPrompt="A directory of garden tools" />
            </NextIntlClientProvider>,
        );
        await userEvent.type(
            screen.getByPlaceholderText(TEXTS.workNamePlaceholder),
            'Garden tools',
        );
    });

    it('sends the cents of a budget typed with a comma', async () => {
        await typeInto('Budget', '2,50');
        await create();

        await waitFor(() => expect(createWorkWithAI).toHaveBeenCalledTimes(1));
        expect(createWorkWithAI.mock.calls[0][0].pluginConfig).toEqual({ budget: 2.5, items: 50 });
    });

    it('names an unreadable number and creates nothing', async () => {
        await typeInto('Budget', 'abc');
        await create();

        expect(toast.error).toHaveBeenCalledWith('Geben Sie eine gültige Zahl ein: Budget');
        expect(createWorkWithAI).not.toHaveBeenCalled();
    });
});
