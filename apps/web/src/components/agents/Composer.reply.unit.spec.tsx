import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnsweredMail } from '@/lib/agent-mail-reply';
import type { AgentMailSender, EmailMessageDetail } from '@/lib/api/email-addresses';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const sendAgentEmailAction = vi.hoisted(() => vi.fn());
vi.mock('@/app/[locale]/(dashboard)/agents/[id]/inbox/compose/actions', () => ({
    sendAgentEmailAction,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

import { Composer } from './Composer';
import { MessageDetail } from './MessageDetail';

const AT = '2026-12-20T12:00:00.000Z';
const SENDER: AgentMailSender = {
    id: 'address-1',
    address: 'support@example.com',
    canSend: true,
};
const ANSWERED: AnsweredMail = {
    id: 'mail-1',
    direction: 'inbound',
    from: 'maria@example.com',
    toAddresses: ['support@example.com'],
    replyTo: [],
    subject: 'Broken lamp',
    bodyText: 'My lamp is broken.',
    bodyHtml: null,
    when: AT,
};

function show(element: React.ReactElement) {
    return render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="Etc/UTC">
            {element}
        </NextIntlClientProvider>,
    );
}

function openReply(sender: AgentMailSender | null | undefined = SENDER) {
    return show(<Composer agentId="agent-1" sender={sender} answered={ANSWERED} />);
}

const messageField = () => screen.getByLabelText<HTMLTextAreaElement>('Message');

function type(text: string) {
    fireEvent.change(messageField(), { target: { value: text } });
}

beforeEach(() => {
    window.localStorage.clear();
    sendAgentEmailAction.mockReset();
    sendAgentEmailAction.mockResolvedValue({ ok: true, providerMessageId: 'provider-1' });
});
afterEach(cleanup);

describe('Composer: the reply to an email', () => {
    it('is filled in and names the address it is sent from', () => {
        openReply();

        expect(screen.getByLabelText('To')).toHaveValue('maria@example.com');
        expect(screen.getByLabelText('Subject')).toHaveValue('Re: Broken lamp');
        expect(messageField().value).toMatch(
            /^\n\nOn .*2026.*, maria@example\.com wrote:\n> My lamp is broken\.$/,
        );
        expect(screen.getByText('support@example.com')).toBeInTheDocument();
    });

    it('is sent in the same conversation, from the address that is shown', async () => {
        openReply();
        type('We send you a new one.');
        await userEvent.click(screen.getByRole('button', { name: 'Send' }));

        expect(sendAgentEmailAction).toHaveBeenCalledWith('agent-1', {
            to: 'maria@example.com',
            cc: '',
            subject: 'Re: Broken lamp',
            bodyText: 'We send you a new one.',
            fromAddressId: 'address-1',
            inReplyToMessageId: 'mail-1',
        });
        expect(await screen.findByRole('status')).toHaveTextContent('provider-1');
        expect(window.localStorage).toHaveLength(0);
    });

    it('keeps the unsent text when the page is left, for this email only', () => {
        openReply().unmount();
        expect(window.localStorage).toHaveLength(0);

        const first = openReply();
        type('We send you');
        first.unmount();

        const fresh = show(<Composer agentId="agent-1" sender={SENDER} />);
        expect(messageField()).toHaveValue('');
        fresh.unmount();

        openReply();
        expect(messageField()).toHaveValue('We send you');
    });

    it('keeps the unsent text when sending did not work', async () => {
        sendAgentEmailAction.mockResolvedValue({ ok: false, error: 'Send failed.' });
        const first = openReply();
        type('We send you a new one.');
        await userEvent.click(screen.getByRole('button', { name: 'Send' }));
        expect(await screen.findByText('Send failed.')).toBeInTheDocument();
        first.unmount();

        openReply();
        expect(messageField()).toHaveValue('We send you a new one.');
    });

    it('drops the text after a second click and shows the quote again', async () => {
        openReply();
        type('Wrong');
        await userEvent.click(screen.getByRole('button', { name: 'Discard this text' }));
        expect(messageField()).toHaveValue('Wrong');
        await userEvent.click(screen.getByRole('button', { name: 'Discard this text' }));

        await waitFor(() => expect(messageField().value).toContain('> My lamp is broken.'));
        expect(window.localStorage).toHaveLength(0);
    });

    it('goes to the address the sender asked for, with both named when that is elsewhere', () => {
        const answered = { ...ANSWERED, replyTo: ['nina@example.org'] };
        show(<Composer agentId="agent-1" sender={SENDER} answered={answered} />);

        const recipient = screen.getByLabelText('To');
        expect(recipient).toHaveValue('nina@example.org');
        const note = screen.getByRole('note');
        expect(note).toHaveTextContent('Answers go to nina@example.org.');
        expect(note).toHaveTextContent('maria@example.com');

        fireEvent.change(recipient, { target: { value: 'maria@example.com' } });
        expect(screen.queryByRole('note')).toBeNull();
    });

    it('leaves from the address the person picks', async () => {
        const sales = { id: 'address-2', address: 'sales@example.com', canSend: true };
        const choices = [SENDER, sales];
        show(
            <Composer
                agentId="agent-1"
                sender={SENDER}
                senderChoices={choices}
                answered={ANSWERED}
            />,
        );
        expect(screen.getByLabelText('From')).toHaveValue('address-1');

        await userEvent.selectOptions(screen.getByLabelText('From'), 'sales@example.com');
        await userEvent.click(screen.getByRole('button', { name: 'Send' }));

        expect(sendAgentEmailAction).toHaveBeenCalledWith(
            'agent-1',
            expect.objectContaining({ fromAddressId: 'address-2' }),
        );
    });

    it('says what is missing when the Agent cannot send', () => {
        openReply(null).unmount();
        openReply({ ...SENDER, canSend: false });

        expect(screen.getByText(/support@example\.com is not confirmed yet/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Confirm the address' })).toHaveAttribute(
            'href',
            '/settings/integrations/emails',
        );
    });
});

describe('MessageDetail: Reply', () => {
    const message = {
        id: 'mail-1',
        agentId: 'agent-1',
        direction: 'inbound',
        from: 'maria@example.com',
        toAddresses: ['support@example.com'],
        subject: 'Broken lamp',
        bodyText: 'My lamp is broken.',
        bodyHtml: null,
        pluginId: 'postmark',
        receivedAt: AT,
        createdAt: AT,
    } as EmailMessageDetail;

    it('leads to the composer for this email', () => {
        show(<MessageDetail agentId="agent-1" message={message} />);

        expect(screen.getByRole('link', { name: 'Reply' })).toHaveAttribute(
            'href',
            '/agents/agent-1/inbox/compose?replyTo=mail-1',
        );
    });

    it('is not offered for a draft that was never sent', () => {
        const draft = { ...message, direction: 'outbound', sentAt: null } as EmailMessageDetail;
        show(<MessageDetail agentId="agent-1" message={draft} />);

        expect(screen.queryByRole('link', { name: 'Reply' })).not.toBeInTheDocument();
    });
});
