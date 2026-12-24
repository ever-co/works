import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ImportPreview } from '@/lib/api/account-transfer.types';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
const toastError = vi.fn();
vi.mock('sonner', () => ({
    toast: { success: vi.fn(), error: (...args: unknown[]) => toastError(...args) },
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
    profile: { username: 'lena.hart', email: 'lena.hart@example.com' },
    workCount: 1,
    totalItemCount: 0,
    userPluginCount: 0,
    conflicts: [],
    missingPlugins: [],
};

async function openFile() {
    const { container } = render(<ImportFlow onClose={vi.fn()} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([JSON.stringify({ version: 2, data: { works: [] } })], 'backup.json', {
        type: 'application/json',
    });
    fireEvent.change(input, { target: { files: [file] } });
    return screen.findByRole('button', { name: 'applyImport' });
}

describe('ImportFlow when the import gets no answer back', () => {
    beforeEach(() => {
        toastError.mockReset();
        applyAccountImport.mockReset();
        previewAccountImport
            .mockReset()
            .mockResolvedValue({ success: true, data: preview, error: null });
    });

    it('says the import may still be running, beside Apply, which stays available', async () => {
        applyAccountImport.mockResolvedValue({
            success: false,
            data: null,
            error: 'HTTP 504',
            unanswered: true,
        });
        const apply = await openFile();

        fireEvent.click(apply);

        expect(await screen.findByRole('status')).toHaveTextContent('applyUnanswered');
        expect(toastError).toHaveBeenCalledWith('applyUnanswered');
        expect(toastError).not.toHaveBeenCalledWith('HTTP 504');
        await waitFor(() =>
            expect(screen.getByRole('button', { name: 'applyImport' })).toBeEnabled(),
        );
    });

    it('keeps the error of an answer that refused the import, without the notice', async () => {
        applyAccountImport.mockResolvedValue({
            success: false,
            data: null,
            error: 'Invalid import payload shape',
        });
        const apply = await openFile();

        fireEvent.click(apply);

        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith('Invalid import payload shape'),
        );
        expect(screen.queryByRole('status')).toBeNull();
    });
});
