import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sendAgentEmailAction = vi.hoisted(() => vi.fn());
vi.mock('@/app/[locale]/(dashboard)/agents/[id]/inbox/compose/actions', () => ({
    sendAgentEmailAction,
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { Composer } from './Composer';

describe('Composer: no answer', () => {
    afterEach(cleanup);

    it('keeps the message that was typed', async () => {
        sendAgentEmailAction.mockRejectedValue(new TypeError('Failed to fetch'));
        const { container } = render(<Composer agentId="agent-1" />);
        const message = screen.getByLabelText('message');
        const subject = screen.getByLabelText('subject');
        fireEvent.change(subject, { target: { value: 'Offer' } });
        fireEvent.change(message, { target: { value: 'Dear Marie, here is the offer.' } });
        fireEvent.submit(container.querySelector('form')!);

        expect(await screen.findByText('noAnswerToChange')).toBeInTheDocument();
        expect(message).toHaveValue('Dear Marie, here is the offer.');
        expect(subject).toHaveValue('Offer');
    });

    it('brings the sentence above the fields into view', async () => {
        const scrolled = vi.fn();
        Element.prototype.scrollIntoView = scrolled;
        sendAgentEmailAction.mockRejectedValue(new TypeError('Failed to fetch'));
        const { container } = render(<Composer agentId="agent-1" />);
        fireEvent.submit(container.querySelector('form')!);

        const sentence = await screen.findByText('noAnswerToChange');
        expect(scrolled.mock.contexts).toEqual([sentence]);
    });
});
