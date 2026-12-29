import type { ReactElement, ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('sonner', () => ({ toast: { error: toastError } }));
vi.mock('./ItemImportWizard', () => ({
    ItemImportWizard: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <p>wizard</p> : null),
}));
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
import { ItemsImportButton } from './ItemsImportButton';

const NOT_KNOWN = { export_enabled: false, import_enabled: false, unavailable: true };
const UNREAD_ITEMS = { error: 'Item export failed', code: 'items_unavailable' };

/** The person looks for a button that was there yesterday. It stays, and says what is wrong. */
describe('the export and import buttons while the settings of a Work cannot be read', () => {
    const fetchMock = vi.fn();
    let settings: object;

    beforeEach(() => {
        settings = NOT_KNOWN;
        fetchMock.mockImplementation(async (url: string) => {
            if (url.endsWith('/settings')) return Response.json(settings);
            return Response.json(UNREAD_ITEMS, { status: 503 });
        });
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    function show(button: ReactElement): void {
        render(
            <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
                {button}
            </NextIntlClientProvider>,
        );
    }

    it('exports nothing and says that the items could not be read', async () => {
        show(<ItemsExportButton workId="w1" />);
        fireEvent.click(await screen.findByRole('button', { name: 'CSV' }));

        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith(
                'The items could not be read. Nothing was exported. ' +
                    'Try again, or check the Git connection of this Work.',
            ),
        );
        expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument();
    });

    it('asks again before it opens the import', async () => {
        show(<ItemsImportButton workId="w1" />);
        fireEvent.click(await screen.findByRole('button', { name: 'Import' }));

        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/Nothing was imported/)),
        );
        expect(screen.queryByText('wizard')).not.toBeInTheDocument();

        settings = { import_enabled: true };
        fireEvent.click(screen.getByRole('button', { name: 'Import' }));
        expect(await screen.findByText('wizard')).toBeInTheDocument();
    });

    it('shows no button when both are switched off', async () => {
        settings = { export_enabled: false, import_enabled: false };
        show(
            <>
                <ItemsExportButton workId="w1" />
                <ItemsImportButton workId="w1" />
            </>,
        );

        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        await fetchMock.mock.results[1].value;
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });
});
