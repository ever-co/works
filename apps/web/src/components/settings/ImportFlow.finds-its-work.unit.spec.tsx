import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { ImportConflict, ImportPreview } from '@/lib/api/account-transfer.types';

const { applyPull } = vi.hoisted(() => ({ applyPull: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('sonner', () => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('@/app/actions/account-transfer', () => ({ applyPull }));
vi.mock('@/app/actions/dashboard', () => ({ checkWorkSlug: vi.fn() }));
vi.mock('@/lib/account/account-import.client', () => ({
    applyAccountImport: vi.fn(),
    previewAccountImport: vi.fn(),
}));

import { ImportFlow } from './ImportFlow';

function renderPreview(conflict: Partial<ImportConflict> = {}) {
    const preview: ImportPreview = {
        valid: true,
        errors: [],
        version: 1,
        includesSecrets: false,
        hasMaskedSecrets: false,
        profile: { username: 'marie', email: 'marie@example.com' },
        workCount: 1,
        totalItemCount: 0,
        userPluginCount: 0,
        conflicts: [
            { slug: 'recipes', existingName: 'Recipes', incomingName: 'Recipes', ...conflict },
        ],
        missingPlugins: [],
    };
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <ImportFlow onClose={vi.fn()} initialPreview={preview} isPullMode />
        </NextIntlClientProvider>,
    );
}

const choices = () => screen.getAllByRole('option').map((option) => option.textContent);

describe('the choices for a Work whose slug is in use', () => {
    it('are all three when the import finds the Work', () => {
        renderPreview();

        expect(choices()).toEqual([
            'Skip (keep existing)',
            'Overwrite existing',
            'Import with new slug',
        ]);
    });

    it.each([
        ['other-owner', /different owner than the one in the file/],
        ['several-works', /made several of your Works from this entry/],
    ] as const)('leave out overwriting for %s, and say why', (notOverwritable, reason) => {
        renderPreview({ notOverwritable });

        expect(choices()).toEqual(['Skip (keep existing)', 'Import with new slug']);
        expect(screen.getByText(reason)).toBeTruthy();
    });
});

describe('the result of an import', () => {
    const scrollIntoView = vi.fn();

    beforeEach(() => {
        Element.prototype.scrollIntoView = scrollIntoView;
        applyPull.mockResolvedValue({
            success: true,
            data: {
                success: true,
                worksCreated: 0,
                worksUpdated: 0,
                worksSkipped: 1,
                userPluginsImported: 0,
                errors: [],
                warnings: [],
            },
        });
    });

    afterEach(() => {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    it('is scrolled into view and its heading has the focus', async () => {
        renderPreview();

        fireEvent.click(screen.getByRole('button', { name: 'Apply Import' }));

        const heading = await screen.findByRole('heading', {
            name: 'Import Completed Successfully',
        });
        await waitFor(() => expect(document.activeElement).toBe(heading));
        expect(scrollIntoView.mock.contexts).toEqual([heading]);
    });
});
