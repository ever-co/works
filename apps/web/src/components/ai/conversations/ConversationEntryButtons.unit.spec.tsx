import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import messages from '../../../../messages/en.json';

vi.mock('@/lib/hooks/use-chat-panel', () => ({ useChatPanel: () => ({ setOpen: vi.fn() }) }));
vi.mock('../ChatProvider', () => ({
    useChatContextOptional: () => ({ openAgentConversation: vi.fn(), openSwitcher: vi.fn() }),
}));

import { MessageAgentButton } from './ConversationEntryButtons';

const LONG_NAME = 'Agent for the weekly newsletter of the Balcony Herbs Club';

describe('MessageAgentButton', () => {
    it('stays on one line with a long name and still tells the whole name', () => {
        render(
            <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                <MessageAgentButton agent={{ id: 'a1', name: LONG_NAME }} />
            </NextIntlClientProvider>,
        );

        const label = `Message ${LONG_NAME}`;
        const button = screen.getByRole('button', { name: label });

        expect(button).toHaveAttribute('title', label);
        expect(button).toHaveClass('max-w-full');
        expect(screen.getByText(label)).toHaveClass('truncate');
    });
});
