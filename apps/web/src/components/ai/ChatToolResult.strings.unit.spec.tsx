// The chat's tool lines and cards read the page's language; the messages the cards send to the
// model stay in English, because the server-side confirmation check reads them.
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ChatToolResult } from './ChatToolResult';

const { sendMessage, connectOAuthProvider, toastError } = vi.hoisted(() => ({
    sendMessage: vi.fn(),
    connectOAuthProvider: vi.fn(),
    toastError: vi.fn(),
}));

vi.mock('./ChatProvider', () => ({ useChatContext: () => ({ sendMessage }) }));
vi.mock('./canvas/CanvasProvider', () => ({ useCanvasOptional: () => null }));
vi.mock('./ChatChangeCard', () => ({
    APP_CHANGE_TOOL: 'request_app_change',
    ChatChangeCard: () => null,
    isAppChangeCardOutput: () => false,
}));
vi.mock('@/app/actions/dashboard/oauth', () => ({ connectOAuthProvider }));
vi.mock('sonner', () => ({ toast: { error: toastError, success: vi.fn() } }));
vi.mock('nextjs-toploader/app', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    getPathname: ({ href }: { href: string }) => href,
    usePathname: () => '/works',
}));

afterEach(() => {
    cleanup();
    sendMessage.mockReset();
    connectOAuthProvider.mockReset();
    toastError.mockReset();
});

type ResultProps = Parameters<typeof ChatToolResult>[0];

function renderIn(locale: string, props: Omit<ResultProps, 'toolCallId'>) {
    return render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <ChatToolResult toolCallId="call-1" {...props} />
        </NextIntlClientProvider>,
    );
}

describe('ChatToolResult tool lines', () => {
    it('names a running tool in German', () => {
        renderIn('de', { toolName: 'listWorks', state: 'input-available' });

        expect(screen.getByText('Works werden abgerufen')).toBeInTheDocument();
    });

    it('keeps the readable name of a generated tool', () => {
        renderIn('de', { toolName: 'create_api_key', state: 'input-available' });

        expect(screen.getByText('Create Api Key')).toBeInTheDocument();
    });

    it('says in German that a tool failed, with its error', () => {
        renderIn('de', { toolName: 'deleteWork', state: 'output-error', errorText: 'Not found' });

        expect(
            screen.getByText('Work wird gelöscht: fehlgeschlagen (Not found)'),
        ).toBeInTheDocument();
    });

    it('says in English that a tool failed, without an error', () => {
        renderIn('en', { toolName: 'deleteWork', state: 'output-error' });

        expect(screen.getByText('Deleting Work failed')).toBeInTheDocument();
    });

    it('marks a finished tool with its German label', () => {
        renderIn('de', {
            toolName: 'syncWork',
            state: 'output-available',
            output: { success: true },
        });

        expect(screen.getByText('Work wird synchronisiert')).toBeInTheDocument();
    });
});

const DELETE_CONFIRMATION = {
    __confirmationRequired: true,
    toolName: 'deleteWork',
    action: 'Delete the work',
    target: 'Demo',
};

describe('ChatToolResult confirmation card', () => {
    it('asks in German before a destructive tool runs', () => {
        renderIn('de', {
            toolName: 'deleteWork',
            state: 'output-available',
            output: DELETE_CONFIRMATION,
        });

        expect(screen.getByText('Diese Aktion bestätigen')).toBeInTheDocument();
        expect(screen.getByText(/Das lässt sich nicht rückgängig machen\./)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeInTheDocument();
    });

    it('confirms in German and still tells the model in English', () => {
        renderIn('de', {
            toolName: 'deleteWork',
            state: 'output-available',
            output: DELETE_CONFIRMATION,
        });

        fireEvent.click(screen.getByRole('button', { name: 'Bestätigen' }));

        expect(screen.getByText('Wird bestätigt…')).toBeInTheDocument();
        expect(sendMessage).toHaveBeenCalledWith(
            'Yes, I confirm — proceed with deleteWork for Demo (confirmed: true, card call-1).',
        );
    });

    it('says of an ordinary change that it can be changed again', () => {
        renderIn('de', {
            toolName: 'putItemInCollection',
            state: 'output-available',
            output: { ...DELETE_CONFIRMATION, confirmationKind: 'change' },
        });

        expect(screen.getByText(/Sie können das jederzeit wieder ändern\./)).toBeInTheDocument();
        expect(screen.queryByText(/nicht rückgängig/)).not.toBeInTheDocument();
    });

    it('says in German what a privileged change does, and that it was cancelled', () => {
        renderIn('de', {
            toolName: 'updateAgent',
            state: 'output-available',
            output: {
                ...DELETE_CONFIRMATION,
                toolName: 'updateAgent',
                confirmationKind: 'privileged',
            },
        });

        expect(
            screen.getByText(
                /Das ändert, was Ihre Agenten tun können, wissen oder gesagt bekommen\./,
            ),
        ).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));

        expect(screen.getByText('Abgebrochen')).toBeInTheDocument();
        expect(sendMessage).toHaveBeenCalledWith(
            'No, cancel updateAgent for Demo — do not proceed.',
        );
    });
});

function searchResults(count: number) {
    return Array.from({ length: count }, (_, index) => ({
        title: `Result ${index + 1}`,
        url: `https://example.com/${index + 1}`,
    }));
}

describe('ChatToolResult result cards', () => {
    it('says in German that search is unavailable', () => {
        renderIn('de', {
            toolName: 'webSearch',
            state: 'output-available',
            output: {
                success: false,
                message: 'No provider',
                setupUrl: 'https://example.com/setup',
            },
        });

        expect(screen.getByText('Suche nicht verfügbar')).toBeInTheDocument();
        expect(
            screen.getByRole('link', { name: 'Suchanbieter konfigurieren' }),
        ).toBeInTheDocument();
    });

    it('says in German that search found nothing', () => {
        renderIn('de', {
            toolName: 'webSearch',
            state: 'output-available',
            output: { success: true, results: [] },
        });

        expect(screen.getByText('Keine Ergebnisse gefunden')).toBeInTheDocument();
    });

    it('counts the hidden search results in German', () => {
        renderIn('de', {
            toolName: 'webSearch',
            state: 'output-available',
            output: { success: true, results: searchResults(8) },
        });

        expect(screen.getByText('+3 weitere Ergebnisse')).toBeInTheDocument();
    });

    it('counts one hidden search result in the English singular', () => {
        renderIn('en', {
            toolName: 'webSearch',
            state: 'output-available',
            output: { success: true, results: searchResults(6) },
        });

        expect(screen.getByText('+1 more result')).toBeInTheDocument();
    });

    it('labels a canvas artifact and the stats row in German', () => {
        renderIn('de', {
            toolName: 'renderChart',
            state: 'output-available',
            output: { __canvas: true, artifact: { id: 'a1', title: 'Weekly visits' } },
        });
        expect(screen.getByText('· im Canvas')).toBeInTheDocument();

        cleanup();
        renderIn('de', {
            toolName: 'getWorkStats',
            state: 'output-available',
            output: { totalWorks: 2, totalItems: 40, activeWebsites: 1 },
        });
        expect(screen.getByText('Works')).toBeInTheDocument();
        expect(screen.getByText('Einträge')).toBeInTheDocument();
    });

    it('says in German that connecting the git provider failed', async () => {
        connectOAuthProvider.mockResolvedValue({ success: false });
        renderIn('de', {
            toolName: 'checkGitConnection',
            state: 'output-available',
            output: { connected: false, availableProviders: [{ id: 'github', name: 'GitHub' }] },
        });

        fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));

        await waitFor(() => expect(toastError).toHaveBeenCalledWith('Verbindung fehlgeschlagen'));
    });
});
