import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const updatedAt = '2026-12-01T09:00:00.000Z';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/ui/show-datetime', () => ({
    SHORT_DATE: {},
    useDateTimeText: () => () => '1 Dec',
}));
vi.mock('./ChatProvider', () => ({
    useChatContext: () => ({
        conversations: [
            { id: 'c1', title: 'Plan my garden Attached files (reference data...', updatedAt },
            { id: 'c2', title: `${'a'.repeat(57)}...`, updatedAt },
            { id: 'c3', title: 'Old idea', updatedAt },
        ],
        conversationsLoading: false,
        conversationId: null,
        refreshConversations: vi.fn(),
        loadConversation: vi.fn(),
        deleteConv: vi.fn(),
    }),
}));

import { ChatHistory } from './ChatHistory';

afterEach(cleanup);

it('shows older titles without the block for the model or the name of the storage', () => {
    render(<ChatHistory onClose={vi.fn()} />);

    expect(screen.getByText('Plan my garden')).toBeInTheDocument();
    expect(screen.getByText('historyUntitled')).toBeInTheDocument();
    expect(screen.getByText('Old idea')).toBeInTheDocument();
});
