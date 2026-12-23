import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Work } from '@/lib/api';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const actions = vi.hoisted(() => ({
    getWorkRuntimeEnv: vi.fn(),
    setWorkRuntimeEnv: vi.fn(),
    setWorkRuntimeEnvVars: vi.fn(),
    testWorkDbConnection: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/app/actions/dashboard/deploy', () => actions);
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast }));

import { RuntimeEnvManagement } from './RuntimeEnvManagement';

const WORK = { id: 'work-1' } as Work;

const NOT_CONFIGURED = {
    success: true,
    mode: 'custom',
    sharedAvailable: true,
    databaseUrl: { configured: false, masked: null },
    managed: ['AUTH_SECRET'],
    env: [],
};

function panel(locale = 'de', messages = localeMessages(locale)) {
    return (
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
            <RuntimeEnvManagement work={WORK} />
        </NextIntlClientProvider>
    );
}

function typeConnection() {
    fireEvent.change(screen.getByPlaceholderText(/^postgresql:/), {
        target: { value: 'postgresql://db.example.com/site' },
    });
}

describe('RuntimeEnvManagement', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        actions.getWorkRuntimeEnv.mockResolvedValue(NOT_CONFIGURED);
    });

    afterEach(() => {
        cleanup();
    });

    it('reads the panel in the language of the page', async () => {
        render(panel());

        expect(screen.getByText('Datenbank und Umgebung')).toBeInTheDocument();
        expect(screen.getByText('Wird geladen…')).toBeInTheDocument();
        expect(await screen.findByText('Für Sie verwaltet')).toBeInTheDocument();
        expect(screen.getByText('Eigene DB')).toBeInTheDocument();
        expect(screen.getByText(/^Nicht konfiguriert\./)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Testen' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Speichern' })).toBeInTheDocument();
        expect(screen.getByText('Von Ever Works verwaltet')).toBeInTheDocument();
        expect(screen.getByText('AUTH_SECRET')).toBeInTheDocument();
    });

    it('names the other choice by its own label', async () => {
        render(panel());

        fireEvent.click(await screen.findByText('Für Sie verwaltet'));

        expect(screen.getByText('Sie verwenden Ever Works DB')).toBeInTheDocument();
        expect(screen.getByText(/Wechseln Sie oben zu „Eigene DB“/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Ever Works DB verwenden' })).toBeInTheDocument();
    });

    it.each([
        ['ar', '”قاعدة بيانات مخصصة“'],
        ['he', '”מסד נתונים משלכם“'],
        ['ja', '「独自の DB」'],
        ['zh', '“自定义数据库”'],
    ])('names the other choice in %s', async (locale, quotedCustomCard) => {
        render(panel(locale));

        fireEvent.click(await screen.findByText('Ever Works DB'));

        const note = screen.getByText((text) => text.includes(quotedCustomCard));
        expect(note).toBeInTheDocument();
    });

    it('says in the language of the page how a test and a save went', async () => {
        actions.testWorkDbConnection.mockResolvedValue({ success: true, ok: true, error: null });
        actions.setWorkRuntimeEnv.mockResolvedValue({
            success: true,
            mode: 'custom',
            sharedAvailable: true,
            databaseUrl: { configured: true, masked: 'postgresql://***' },
        });
        render(panel());
        await screen.findByText('Eigene DB');

        typeConnection();
        fireEvent.click(screen.getByRole('button', { name: 'Testen' }));
        expect(await screen.findByText('Verbindung erfolgreich.')).toBeInTheDocument();

        await waitFor(() =>
            expect(screen.getByRole('button', { name: 'Speichern' })).toBeEnabled(),
        );
        fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith(
                expect.stringMatching(/^DATABASE_URL gespeichert\./),
            ),
        );
    });

    it('says that the environment could not be loaded when the API gives no reason', async () => {
        actions.getWorkRuntimeEnv.mockResolvedValue({ ...NOT_CONFIGURED, success: false });
        render(panel());

        expect(
            await screen.findByText('Die Laufzeitumgebung konnte nicht geladen werden'),
        ).toBeInTheDocument();
        expect(screen.getByText(/^Der aktuelle Wert ist nicht verfügbar\./)).toBeInTheDocument();
    });

    it('keeps what was typed when the page hands over its texts again', async () => {
        const { rerender } = render(panel());
        await screen.findByText('Eigene DB');
        typeConnection();

        rerender(panel('de', structuredClone(localeMessages('de'))));

        expect(actions.getWorkRuntimeEnv).toHaveBeenCalledTimes(1);
        expect(screen.getByPlaceholderText(/^postgresql:/)).toHaveValue(
            'postgresql://db.example.com/site',
        );
    });
});
