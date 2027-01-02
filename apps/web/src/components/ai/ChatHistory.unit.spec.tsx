import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const updatedAt = '2026-12-01T09:00:00.000Z';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/ui/show-datetime', () => ({
    SHORT_DATE: {},
    useDateTimeText: () => () => '1 Dec',
}));

const showOlder = vi.fn();
const refreshConversations = vi.fn();
const chatContext = vi.fn();
vi.mock('./ChatProvider', () => ({ useChatContext: () => chatContext() }));

import { ChatHistory } from './ChatHistory';

const CHATS = [
    { id: 'c1', title: 'Plan my garden Attached files (reference data...', updatedAt },
    { id: 'c2', title: `${'a'.repeat(57)}...`, updatedAt },
    { id: 'c3', title: 'Old idea', updatedAt },
];

function setContext(changes: object = {}) {
    chatContext.mockReturnValue({
        conversations: CHATS,
        conversationsLoading: false,
        conversationsFailed: false,
        olderConversations: { exist: false, loading: false, failed: false, show: showOlder },
        conversationId: null,
        refreshConversations,
        loadConversation: vi.fn(),
        deleteConv: vi.fn(),
        ...changes,
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    setContext();
});
afterEach(cleanup);

it('shows older titles without the block for the model or the name of the storage', () => {
    render(<ChatHistory onClose={vi.fn()} />);

    expect(screen.getByText('Plan my garden')).toBeInTheDocument();
    expect(screen.getByText('historyUntitled')).toBeInTheDocument();
    expect(screen.getByText('Old idea')).toBeInTheDocument();
});

it('offers the older chats only while there are some', () => {
    const { rerender } = render(<ChatHistory onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'show' })).toBeNull();

    setContext({
        olderConversations: { exist: true, loading: false, failed: false, show: showOlder },
    });
    rerender(<ChatHistory onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'show' }));

    expect(showOlder).toHaveBeenCalledTimes(1);
});

it('names the delete button of each chat and shows it without a mouse', () => {
    const deleteConv = vi.fn().mockResolvedValue(undefined);
    setContext({ deleteConv });
    render(<ChatHistory onClose={vi.fn()} />);

    const buttons = screen.getAllByRole('button', { name: 'deleteConversation' });
    expect(buttons).toHaveLength(CHATS.length);
    expect(buttons[2]).toHaveClass('max-lg:opacity-100', 'focus-visible:opacity-100');

    fireEvent.click(buttons[2]);
    expect(deleteConv).toHaveBeenCalledWith('c3');
});

it('says that the chats could not be read instead of "no conversations"', () => {
    setContext({ conversations: [], conversationsFailed: true });
    render(<ChatHistory onClose={vi.fn()} />);
    expect(screen.getByText('loadError')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-history-empty')).toBeNull();

    refreshConversations.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'tryAgain' }));
    expect(refreshConversations).toHaveBeenCalledTimes(1);
});
