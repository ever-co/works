import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ImportPreview, ImportResult } from '@/lib/api/account-transfer.types';

const { applyPull } = vi.hoisted(() => ({ applyPull: vi.fn() }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/actions/account-transfer', () => ({ applyPull }));
vi.mock('@/lib/account/account-import.client', () => ({
    applyAccountImport: vi.fn(),
    previewAccountImport: vi.fn(),
}));

import { ImportFlow } from './ImportFlow';

/**
 * The server writes its import messages in English. On an Arabic or Hebrew page
 * each one keeps its own reading direction, so its full stop stays at its end.
 */
function preview(overrides: Partial<ImportPreview>): ImportPreview {
    return {
        valid: true,
        errors: [],
        version: 2,
        includesSecrets: false,
        hasMaskedSecrets: false,
        profile: { username: 'lena.hart', email: 'lena.hart@example.com' },
        workCount: 1,
        totalItemCount: 0,
        userPluginCount: 0,
        conflicts: [],
        missingPlugins: [],
        ...overrides,
    };
}

function result(overrides: Partial<ImportResult>): ImportResult {
    return {
        success: true,
        worksCreated: 1,
        worksUpdated: 0,
        worksSkipped: 0,
        userPluginsImported: 0,
        errors: [],
        warnings: [],
        ...overrides,
    };
}

describe('ImportFlow reading direction of server messages', () => {
    it('reads each error of a refused file in its own direction', () => {
        render(
            <ImportFlow
                onClose={vi.fn()}
                initialPreview={preview({
                    valid: false,
                    errors: ['Unsupported export version: 3.'],
                })}
            />,
        );

        expect(screen.getByText('Unsupported export version: 3.')).toHaveAttribute('dir', 'auto');
    });

    it('reads each warning and error of an import in its own direction', async () => {
        const warning = 'Skill plan-meeting: file "checklist.md" not restored.';
        const error = 'Work reading-club: the name is too long.';
        applyPull.mockResolvedValue({
            success: true,
            data: result({ warnings: [warning], errors: [error] }),
        });
        render(<ImportFlow onClose={vi.fn()} initialPreview={preview({})} isPullMode />);

        fireEvent.click(screen.getByRole('button', { name: 'applyImport' }));

        expect(await screen.findByText(warning)).toHaveAttribute('dir', 'auto');
        expect(screen.getByText(error)).toHaveAttribute('dir', 'auto');
    });
});
