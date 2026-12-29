import type { ReactElement } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const actions = vi.hoisted(() => ({
    getWebsiteSettings: vi.fn(),
    updateWebsiteSettings: vi.fn(),
    getAdvancedPrompts: vi.fn(),
    updateAdvancedPrompts: vi.fn(),
    getComparisonAiConfig: vi.fn(),
    saveComparisonCustomPrompt: vi.fn(),
}));

vi.mock('@/app/actions/dashboard/works', () => actions);
vi.mock('@/app/actions/dashboard/comparisons', () => actions);
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { AdvancedPromptsSettings } from './AdvancedPromptsSettings';
import { ItemImportExportSettings } from './ItemImportExportSettings';
import { WebsiteConfigSettings } from './WebsiteConfigSettings';
import { DeployConfigDialog } from '../deploy/DeployConfigDialog';

const NOT_READ = { success: false, error: 'offline' };
const BLANKS_FOR_UNREAD = {
    success: true,
    data: {
        company_name: 'my-work',
        company_website: '',
        settings: {},
        custom_menu: { header: [], footer: [] },
        unavailable: true,
    },
};
const STORED = {
    success: true,
    data: {
        company_name: 'Bike shops of Utrecht',
        company_website: 'https://bikes.example.com',
        settings: { export_enabled: true },
        custom_menu: { header: [{ label: 'Map', path: '/map' }], footer: [] },
    },
};

function show(element: ReactElement): void {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            {element}
        </NextIntlClientProvider>,
    );
}

function openCard(name: RegExp): void {
    fireEvent.click(screen.getByRole('button', { name }));
}

function saveButton(): HTMLElement | null {
    return screen.queryByRole('button', { name: /^Save/ });
}

const tryAgain = () => fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

/** A card that shows blanks after a failed read writes them over the real values with one click. */
describe('a settings card whose values could not be read', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        actions.getWebsiteSettings.mockResolvedValue(NOT_READ);
        actions.getAdvancedPrompts.mockResolvedValue(NOT_READ);
    });

    it.each([
        ['did not answer', NOT_READ],
        ['answered blanks for a repository it cannot read', BLANKS_FOR_UNREAD],
    ])('has no website form when the server %s', async (_case, answer) => {
        actions.getWebsiteSettings.mockResolvedValue(answer);
        show(<WebsiteConfigSettings workId="work-1" />);
        openCard(/Website/);

        expect(await screen.findByText('Failed to load website settings')).toBeInTheDocument();
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
        expect(saveButton()).not.toBeInTheDocument();
    });

    it('opens the website form with the stored values once "Try again" worked', async () => {
        show(<WebsiteConfigSettings workId="work-1" />);
        openCard(/Website/);
        await screen.findByText('Failed to load website settings');

        actions.getWebsiteSettings.mockResolvedValue(STORED);
        tryAgain();

        expect(await screen.findByDisplayValue('Bike shops of Utrecht')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(saveButton()).toBeEnabled();
    });

    it('has no switches for import and export until they are known', async () => {
        show(<ItemImportExportSettings workId="work-1" />);
        openCard(/import/i);

        const notice = await screen.findByText('Failed to load item import/export settings');
        expect(notice).toBeInTheDocument();
        expect(screen.queryByRole('switch')).not.toBeInTheDocument();
        expect(saveButton()).not.toBeInTheDocument();

        actions.getWebsiteSettings.mockResolvedValue(STORED);
        tryAgain();

        await waitFor(() => expect(saveButton()).toBeInTheDocument());
        expect(actions.getWebsiteSettings).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['generation', /Standard Pipeline/],
        ['comparisons', /Comparison/],
    ])('has no empty prompts for %s that a click would store', async (_part, card) => {
        actions.getComparisonAiConfig.mockResolvedValue({
            currentConfig: { customPrompt: null },
            availableProviders: [],
            unavailable: true,
        });
        show(<AdvancedPromptsSettings workId="work-1" />);
        openCard(card);

        const notice = 'Your prompts could not be loaded. Nothing is changed.';
        expect(await screen.findByText(notice)).toBeInTheDocument();
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
        expect(saveButton()).not.toBeInTheDocument();
    });

    it('still opens the prompts of a Work that has none of its own', async () => {
        actions.getAdvancedPrompts.mockResolvedValue({ success: true, data: null });
        show(<AdvancedPromptsSettings workId="work-1" />);
        openCard(/Standard Pipeline/);

        expect(await screen.findAllByRole('textbox')).toHaveLength(7);
        expect(saveButton()).toBeEnabled();
    });

    it('deploys without saving, and never with blanks', async () => {
        const onConfirm = vi.fn();
        show(<DeployConfigDialog open workId="work-1" onConfirm={onConfirm} onCancel={vi.fn()} />);

        expect(await screen.findByText('Failed to load current settings')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save & Deploy' })).toBeDisabled();

        fireEvent.click(screen.getByRole('button', { name: 'Skip & Deploy' }));
        expect(onConfirm).toHaveBeenCalledWith(null);
    });
});
