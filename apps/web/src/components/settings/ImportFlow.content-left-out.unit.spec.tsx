import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ImportPreview, ImportResult } from '@/lib/api/account-transfer.types';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
const toastSuccess = vi.fn();
const toastWarning = vi.fn();
vi.mock('sonner', () => ({
    toast: {
        success: (...args: unknown[]) => toastSuccess(...args),
        warning: (...args: unknown[]) => toastWarning(...args),
        error: vi.fn(),
    },
}));
vi.mock('@/app/actions/account-transfer', () => ({ applyPull: vi.fn() }));
const applyAccountImport = vi.fn();
const previewAccountImport = vi.fn();
vi.mock('@/lib/account/account-import.client', () => ({
    applyAccountImport: (...args: unknown[]) => applyAccountImport(...args),
    previewAccountImport: (...args: unknown[]) => previewAccountImport(...args),
}));

import { ImportFlow } from './ImportFlow';

const preview: ImportPreview = {
    valid: true,
    errors: [],
    version: 2,
    includesSecrets: false,
    hasMaskedSecrets: false,
    profile: { username: 'nadia.okafor', email: 'nadia.okafor@example.com' },
    workCount: 2,
    totalItemCount: 3,
    userPluginCount: 0,
    conflicts: [],
    missingPlugins: [],
};

const leftOutWarning =
    'The content of work "recipes" is in your file but not in a repository yet: no Git account is connected. Connect one in Settings > Git Providers, then import the file again.';

function resultWith(over: Partial<ImportResult>): ImportResult {
    return {
        success: true,
        worksCreated: 2,
        worksUpdated: 0,
        worksSkipped: 0,
        userPluginsImported: 0,
        errors: [],
        warnings: [],
        ...over,
    };
}

async function importFile(result: ImportResult) {
    applyAccountImport.mockResolvedValue({ success: true, data: result, error: null });
    const { container } = render(<ImportFlow onClose={vi.fn()} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([JSON.stringify({ version: 2, data: { works: [] } })], 'backup.json', {
        type: 'application/json',
    });
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.click(await screen.findByRole('button', { name: 'applyImport' }));
}

describe('ImportFlow when the content of a Work did not arrive', () => {
    beforeEach(() => {
        toastSuccess.mockReset();
        toastWarning.mockReset();
        applyAccountImport.mockReset();
        previewAccountImport
            .mockReset()
            .mockResolvedValue({ success: true, data: preview, error: null });
    });

    it('says the import finished without all its content, never a full success', async () => {
        await importFile(
            resultWith({ worksWithoutContent: ['recipes'], warnings: [leftOutWarning] }),
        );

        expect(await screen.findByRole('heading', { name: 'resultPartial' })).toBeInTheDocument();
        expect(screen.queryByText('resultSuccess')).toBeNull();
        expect(screen.getByText(leftOutWarning)).toBeInTheDocument();
        expect(toastWarning).toHaveBeenCalledWith('resultPartial');
        expect(toastSuccess).not.toHaveBeenCalled();
    });

    it('names each repository the import created', async () => {
        await importFile(resultWith({ createdRepositories: ['nadia/atlases-data'] }));

        expect(await screen.findByText('createdRepositories')).toBeInTheDocument();
        expect(screen.getByText('nadia/atlases-data')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'resultSuccess' })).toBeInTheDocument();
        expect(toastSuccess).toHaveBeenCalledWith('importSuccess');
    });
});
