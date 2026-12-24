import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const { downloadFromUrl, toastError } = vi.hoisted(() => ({
    downloadFromUrl: vi.fn(),
    toastError: vi.fn(),
}));
vi.mock('./downloadFromUrl', () => ({ downloadFromUrl }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('sonner', () => ({ toast: { error: toastError } }));
vi.mock('@/components/ui/dropdown-menu', () => ({
    DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuItem: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
        <button type="button" onClick={onClick}>
            {children}
        </button>
    ),
}));

import { ItemsExportButton } from './ItemsExportButton';

describe('ItemsExportButton in German', () => {
    beforeEach(() => {
        const settings = { json: () => Promise.resolve({ export_enabled: true }) };
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(settings));
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
                <ItemsExportButton workId="w1" />
            </NextIntlClientProvider>,
        );
    });

    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
        vi.unstubAllGlobals();
    });

    it('says what is being downloaded', async () => {
        downloadFromUrl.mockReturnValueOnce(new Promise(() => undefined));
        expect(await screen.findByRole('button', { name: 'Exportieren' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'CSV' }));
        expect(await screen.findByText('CSV wird heruntergeladen…')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Wird exportiert…' })).toBeDisabled();
    });

    it('says why an export failed', async () => {
        downloadFromUrl.mockRejectedValueOnce(new Error('Not found'));
        fireEvent.click(await screen.findByRole('button', { name: 'Excel (.xlsx)' }));
        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith('Export fehlgeschlagen: Not found'),
        );
    });
});
