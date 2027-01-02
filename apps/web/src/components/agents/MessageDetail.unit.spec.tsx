import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { EmailMessageDetail } from '@/lib/api/email-addresses';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
import { MessageDetail } from './MessageDetail';

const order: EmailMessageDetail = {
    id: 'message-1',
    agentId: 'agent-1',
    pluginId: 'resend',
    direction: 'inbound',
    from: 'orders@example.com',
    toAddresses: ['support@example.com'],
    ccAddresses: null,
    bccAddresses: null,
    subject: 'Thank you for your order',
    bodyText: 'Your two planters leave our house on Monday.',
    bodyHtml: '<p>Your two planters leave our house on Monday.</p>',
    deliveryStatus: null,
    taskId: null,
    conversationId: null,
    providerMessageId: null,
    receivedAt: '2026-12-29T08:55:00.000Z',
    sentAt: null,
    createdAt: '2026-12-29T08:55:00.000Z',
};

function show(message: EmailMessageDetail) {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <MessageDetail agentId="agent-1" message={message} />
        </NextIntlClientProvider>,
    );
}

describe('MessageDetail', () => {
    // An email that names no colors is black on whatever lies behind it.
    it('puts an HTML email on white, also in the dark theme', () => {
        show(order);
        const frame = screen.getByTitle('Message body');
        expect(frame).toHaveAttribute('srcdoc', order.bodyHtml);
        expect(frame).toHaveClass('bg-white');
    });

    it('shows a plain email as text', () => {
        show({ ...order, bodyHtml: null });
        expect(screen.getByText(order.bodyText)).toBeInTheDocument();
        expect(screen.queryByTitle('Message body')).not.toBeInTheDocument();
    });

    it('keeps the note about another answer address readable in the dark theme', () => {
        show({ ...order, replyToAddresses: ['orders@example.org'] });
        const note = screen.getByRole('note');
        expect(note).toHaveTextContent('orders@example.org');
        expect(note).toHaveClass('bg-amber-50', 'dark:bg-amber-500/10', 'dark:text-amber-200');
    });
});
