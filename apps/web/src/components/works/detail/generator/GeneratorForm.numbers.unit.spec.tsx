import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const router = { push: vi.fn(), back: vi.fn(), refresh: vi.fn(), replace: vi.fn() };
vi.mock('@/i18n/navigation', () => ({ useRouter: () => router, Link: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const generateItems = vi.fn();
const getFormSchema = vi.fn();
vi.mock('@/app/actions/dashboard/generator', () => ({
    generateItems: (...args: unknown[]) => generateItems(...args),
    updateItems: vi.fn(),
    checkPromptTopic: vi.fn(),
}));
vi.mock('@/app/actions/dashboard/generator-form', () => ({
    getFormSchema: () => getFormSchema(),
}));
vi.mock('@/app/actions/dashboard/works', () => ({ updateWorkTemplate: vi.fn() }));
vi.mock('@/app/actions/dashboard/deploy', () => ({ switchWebsiteTemplate: vi.fn() }));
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
vi.mock('../WorkDetailContext', () => ({
    useWorkDetail: () => ({ updateGenerateStatus: vi.fn() }),
}));
// Sections that play no part in the numbers.
vi.mock('./GenerationProgress', () => ({ GenerationProgress: () => null }));
vi.mock('@/components/works/shared/ProviderSelectionSection', () => ({
    ProviderSelectionSection: () => null,
}));
vi.mock('@/components/works/shared/WebsiteTemplateSelector', () => ({
    WebsiteTemplateSelector: () => null,
}));

import { GeneratorForm } from './GeneratorForm';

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
const WORK = { id: 'work-1', name: 'Gardens', description: 'Garden guides' } as never;
const NEVER_GENERATED = {} as never;
const TEXTS = localeMessages('de').dashboard.workDetail.generator;

async function typeInto(label: string, text: string) {
    const field = await screen.findByRole('textbox', { name: label });
    await userEvent.clear(field);
    if (text !== '') await userEvent.type(field, text);
}

const send = () => userEvent.click(screen.getByRole('button', { name: TEXTS.startGeneration }));
const foldGroup = () => userEvent.click(screen.getByRole('button', { name: /Scope/ }));
const sentConfig = () => generateItems.mock.calls[0][1].pluginConfig;

describe('GeneratorForm: the numbers of the pipeline', () => {
    beforeEach(async () => {
        vi.clearAllMocks();
        generateItems.mockResolvedValue({ success: true });
        getFormSchema.mockResolvedValue({ success: true, data: SCHEMA });
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <GeneratorForm
                    workId="work-1"
                    work={WORK}
                    config={NEVER_GENERATED}
                    websiteTemplates={[]}
                />
            </NextIntlClientProvider>,
        );
        const prompt = screen.getByPlaceholderText(TEXTS.promptPlaceholder);
        await userEvent.type(prompt, 'Guides for small gardens');
    });

    it('sends the cents of a budget typed with a comma', async () => {
        await typeInto('Budget', '2,50');
        await send();

        await waitFor(() => expect(generateItems).toHaveBeenCalledTimes(1));
        expect(sentConfig()).toEqual({ budget: 2.5, items: 50 });
    });

    it('sends no budget of 1 for 1.000, asks and names the limits for the thousand', async () => {
        await typeInto('Budget', '1.000');
        await send();
        expect(generateItems).not.toHaveBeenCalled();

        const question = within(screen.getByTestId('number-choice'));
        await userEvent.click(question.getByText('1000'));
        await send();

        expect(generateItems).not.toHaveBeenCalled();
        const budget = screen.getByRole<HTMLInputElement>('textbox', { name: 'Budget' });
        const limits = 'Budget: Geben Sie einen Wert von 1 bis 500 ein';
        expect(budget.validationMessage).toBe(limits);
    });

    it('leaves an emptied number to the pipeline', async () => {
        await typeInto('Items', '');
        await send();

        await waitFor(() => expect(generateItems).toHaveBeenCalledTimes(1));
        expect(sentConfig()).toBeUndefined();
    });

    it('names an unreadable number in a folded group and sends nothing', async () => {
        await typeInto('Budget', 'abc');
        await foldGroup();
        await send();

        expect(toast.error).toHaveBeenCalledWith('Geben Sie eine gültige Zahl ein: Budget');
        expect(generateItems).not.toHaveBeenCalled();
    });
});
