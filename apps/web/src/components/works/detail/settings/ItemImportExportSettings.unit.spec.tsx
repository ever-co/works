import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const { getWebsiteSettings, updateWebsiteSettings, toast } = vi.hoisted(() => ({
    getWebsiteSettings: vi.fn(),
    updateWebsiteSettings: vi.fn(),
    toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock('@/app/actions/dashboard/works', () => ({ getWebsiteSettings, updateWebsiteSettings }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('sonner', () => ({ toast }));

import { ItemImportExportSettings } from './ItemImportExportSettings';

/** The block that turns the import and export of items on was in English on every page. */
describe('ItemImportExportSettings', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getWebsiteSettings.mockResolvedValue({ success: true, data: { settings: {} } });
        updateWebsiteSettings.mockResolvedValue({ success: true });
    });

    function open(): void {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
                <ItemImportExportSettings workId="work-1" />
            </NextIntlClientProvider>,
        );
        fireEvent.click(screen.getByRole('button', { name: /Import und Export von Einträgen/ }));
    }

    it('reads German and names both limits', async () => {
        open();

        expect(await screen.findByText('Export von Einträgen aktivieren')).toBeInTheDocument();
        expect(screen.getByText('Import von Einträgen aktivieren')).toBeInTheDocument();
        expect(screen.getByText(/Die Obergrenze ist 2000, der Standard 500/)).toBeInTheDocument();
        expect(document.body).not.toHaveTextContent(/\b(Enable|Max rows|Default|Save|Bulk)\b/);
    });

    async function saveWithRows(typed: string) {
        open();
        const field = await screen.findByLabelText(/Zeilen/);
        fireEvent.change(field, { target: { value: '' } });
        expect(field).toHaveDisplayValue('');
        fireEvent.change(field, { target: { value: typed } });
        fireEvent.blur(field);
        fireEvent.click(screen.getByRole('button', { name: 'Einstellungen speichern' }));
        return field;
    }

    it.each([
        ['1200', '1200', 1200],
        ['1.200', '1200', 1200],
        ['5000', '2000', 2000],
        ['', '', 500],
    ])('takes "%s" rows as "%s"', async (typed, shown, rows) => {
        expect(await saveWithRows(typed)).toHaveDisplayValue(shown);

        expect(updateWebsiteSettings).toHaveBeenCalledWith(
            'work-1',
            expect.objectContaining({ import_max_rows: rows }),
        );
    });

    it('asks for a whole number of rows instead of taking "1,5"', async () => {
        await saveWithRows('1,5');

        expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/ganze Zahl/));
        expect(updateWebsiteSettings).not.toHaveBeenCalled();
    });

    it('confirms in German that the settings are saved', async () => {
        open();

        fireEvent.click(await screen.findByRole('button', { name: 'Einstellungen speichern' }));

        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith(
                'Einstellungen für Import und Export gespeichert',
            ),
        );
    });

    it('says in German that the settings could not be loaded', async () => {
        getWebsiteSettings.mockRejectedValue(new Error('offline'));

        open();

        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith(
                'Einstellungen für Import und Export konnten nicht geladen werden',
            ),
        );
    });
});
