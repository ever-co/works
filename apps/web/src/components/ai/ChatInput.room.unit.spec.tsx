import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ChatInput } from './ChatInput';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    usePathname: () => '/works',
    useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('./ChatProvider', () => ({
    useChatContext: () => ({
        providers: [{ id: 'openrouter', name: 'OpenRouter', models: [] }],
        selectedProvider: 'openrouter',
        selectedModel: null,
        setSelectedModel: vi.fn(),
    }),
}));
vi.mock('./ChatDictation', () => ({ ChatDictation: () => null }));

const HINT = 'Enter zum Senden · Shift+Enter für neue Zeile';

function renderComposer() {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            <ChatInput isStreaming={false} onSubmit={vi.fn()} onStop={vi.fn()} />
        </NextIntlClientProvider>,
    );
}

/**
 * The model name and the hint share one line, in a panel the person can make narrow and in
 * languages with long words. jsdom has no layout, so the rules that keep them apart are pinned.
 */
describe('the room for the model name and the send hint', () => {
    it('keeps the model button inside the box it is given, however long the name', () => {
        renderComposer();
        const button = screen.getByTestId('chat-model-selector');
        expect(button).toHaveTextContent('Anbieter-Standard');
        expect(button).toHaveClass('max-w-full');
        expect(button.parentElement).toHaveClass('min-w-0', 'max-w-40');
        expect(button.firstElementChild).toHaveClass('truncate');
    });

    it('gives the hint only the room the controls leave', () => {
        renderComposer();
        const hint = screen.getByTitle(HINT);
        expect(hint).toHaveTextContent(HINT);
        expect(hint).toHaveClass('min-w-0', 'flex-1', 'truncate');
    });
});
