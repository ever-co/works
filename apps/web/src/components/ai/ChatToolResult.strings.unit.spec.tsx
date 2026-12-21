// The chat's tool lines and cards read the page's language; the messages the cards send to the
// model stay in English, because the server-side confirmation check reads them.
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ChatToolResult } from './ChatToolResult';

const { sendMessage } = vi.hoisted(() => ({ sendMessage: vi.fn() }));

vi.mock('./ChatProvider', () => ({ useChatContext: () => ({ sendMessage }) }));
vi.mock('./canvas/CanvasProvider', () => ({ useCanvasOptional: () => null }));
vi.mock('./ChatChangeCard', () => ({
    APP_CHANGE_TOOL: 'request_app_change',
    ChatChangeCard: () => null,
    isAppChangeCardOutput: () => false,
}));
vi.mock('@/app/actions/dashboard/oauth', () => ({ connectOAuthProvider: vi.fn() }));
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

        expect(screen.getByText('Werke werden abgerufen')).toBeInTheDocument();
    });

    it('keeps the readable name of a generated tool', () => {
        renderIn('de', { toolName: 'create_api_key', state: 'input-available' });

        expect(screen.getByText('Create Api Key')).toBeInTheDocument();
    });

    it('says in German that a tool failed, with its error', () => {
        renderIn('de', { toolName: 'deleteWork', state: 'output-error', errorText: 'Not found' });

        expect(
            screen.getByText('Werk wird gelöscht: fehlgeschlagen (Not found)'),
        ).toBeInTheDocument();
    });

    it('says in English that a tool failed, without an error', () => {
        renderIn('en', { toolName: 'deleteWork', state: 'output-error' });

        expect(screen.getByText('Deleting work failed')).toBeInTheDocument();
    });

    it('marks a finished tool with its German label', () => {
        renderIn('de', {
            toolName: 'syncWork',
            state: 'output-available',
            output: { success: true },
        });

        expect(screen.getByText('Werk wird synchronisiert')).toBeInTheDocument();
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
