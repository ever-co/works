import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { ImportPreview } from '@/lib/api/account-transfer.types';

const { applyPull, checkWorkSlug } = vi.hoisted(() => ({
    applyPull: vi.fn(),
    checkWorkSlug: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('sonner', () => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('@/app/actions/account-transfer', () => ({ applyPull }));
vi.mock('@/app/actions/dashboard', () => ({ checkWorkSlug }));
vi.mock('@/lib/account/account-import.client', () => ({
    applyAccountImport: vi.fn(),
    previewAccountImport: vi.fn(),
}));

import { ImportFlow } from './ImportFlow';

const PREVIEW: ImportPreview = {
    valid: true,
    errors: [],
    version: 1,
    includesSecrets: false,
    hasMaskedSecrets: false,
    profile: { username: 'sam', email: 'sam@example.com' },
    workCount: 1,
    totalItemCount: 0,
    userPluginCount: 0,
    conflicts: [{ slug: 'recipes', existingName: 'Recipes', incomingName: 'Recipes' }],
    missingPlugins: [],
};

function importUnderNewSlug() {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <ImportFlow onClose={vi.fn()} initialPreview={PREVIEW} isPullMode />
        </NextIntlClientProvider>,
    );
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'rename' } });
}

const nameField = () => screen.getByLabelText<HTMLInputElement>('New slug');
const applyButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Apply Import' });

describe('importing a Work whose slug is in use under a new slug', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        applyPull.mockResolvedValue({ success: false, error: 'stop here' });
        checkWorkSlug.mockImplementation(async (slug: string) => {
            if (slug !== 'recipes-imported') return { available: true, slug };
            return { available: false, slug, suggestion: 'recipes-imported-2' };
        });
    });

    it('sends the slug the person typed', async () => {
        importUnderNewSlug();
        expect(nameField().value).toBe('recipes-imported');

        fireEvent.change(nameField(), { target: { value: 'Family recipes' } });
        await screen.findByText('family-recipes is available');
        fireEvent.click(applyButton());

        await waitFor(() =>
            expect(applyPull).toHaveBeenCalledWith([
                { slug: 'recipes', strategy: 'rename', newSlug: 'family-recipes' },
            ]),
        );
    });

    it('offers a free slug when the proposed one is taken, and waits until then', async () => {
        importUnderNewSlug();

        const suggestion = await screen.findByRole('button', { name: 'Use recipes-imported-2' });
        expect(applyButton().disabled).toBe(true);

        fireEvent.click(suggestion);
        await screen.findByText('recipes-imported-2 is available');
        expect(applyButton().disabled).toBe(false);
    });

    it('does not import a Work without a slug', () => {
        importUnderNewSlug();

        fireEvent.change(nameField(), { target: { value: ' ' } });

        expect(screen.getByText('Enter a slug for the new Work.')).toBeTruthy();
        expect(applyButton().disabled).toBe(true);
    });

    it('lets the import go on when the slug cannot be checked', async () => {
        checkWorkSlug.mockResolvedValue({ error: 'offline' });
        importUnderNewSlug();

        await screen.findByText(/^The slug could not be checked/);
        expect(applyButton().disabled).toBe(false);
    });

    it('checks a slug again that could not be checked before', async () => {
        checkWorkSlug.mockResolvedValueOnce({ error: 'offline' });
        importUnderNewSlug();
        await screen.findByText(/^The slug could not be checked/);

        fireEvent.change(nameField(), { target: { value: '' } });
        fireEvent.change(nameField(), { target: { value: 'recipes-imported' } });

        expect(
            await screen.findByText('recipes-imported already exists in your Works'),
        ).toBeTruthy();
        expect(applyButton().disabled).toBe(true);
    });

    it('asks for no slug while the Work is skipped', () => {
        importUnderNewSlug();
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'skip' } });

        expect(screen.queryByLabelText('New slug')).toBeNull();
        expect(applyButton().disabled).toBe(false);
    });
});
