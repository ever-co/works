import { toComposioEventEnvelope } from './composio-trigger-event';

const subscription = {
    toolkitSlug: 'GMAIL',
    triggerSlug: 'GMAIL_NEW_GMAIL_MESSAGE',
    composioTriggerId: 'tg_1',
    composioConnectedAccountId: 'ca_1',
};

const envelopeOf = (data: unknown, over: Record<string, unknown> = {}) =>
    toComposioEventEnvelope({
        subscription,
        deliveryId: 'msg_1',
        timestamp: '2026-12-28T09:00:00.000Z',
        data,
        ...over,
    });

describe('a delivery of a Composio trigger as an event', () => {
    it('says who wrote what in an e-mail', () => {
        const envelope = envelopeOf({
            messageId: '18f0',
            sender: 'Marie Example <marie@example.com>',
            subject: 'Offer for\r\n January',
            messageText: 'Hello Paul,\nhere is the offer.',
        });

        expect(envelope).toMatchObject({
            source: 'composio',
            sourceEventId: 'msg_1',
            kind: 'composio.gmail_new_gmail_message',
            occurredAt: '2026-12-28T09:00:00.000Z',
            actor: { name: 'Marie Example <marie@example.com>' },
            subject: { type: 'gmail', externalId: '18f0', title: 'Offer for January' },
            payload: {
                toolkit: 'GMAIL',
                trigger: 'GMAIL_NEW_GMAIL_MESSAGE',
                triggerId: 'tg_1',
                connectedAccountId: 'ca_1',
                text: 'Hello Paul,\nhere is the offer.',
            },
        });
        expect(envelope.sourceUrl).toBeUndefined();
    });

    it('finds the same one level down, with a link and the name of a person', () => {
        const envelope = envelopeOf({
            action: 'create',
            data: { id: 7, title: 'Fix login', url: 'https://tracker.example.com/7' },
            actor: { name: 'Mara' },
        });

        expect(envelope.subject).toMatchObject({ externalId: '7', title: 'Fix login' });
        expect(envelope.sourceUrl).toBe('https://tracker.example.com/7');
        expect(envelope.actor).toEqual({ name: 'Mara' });
    });

    it('takes the start of the text when there is no title', () => {
        const envelope = envelopeOf({ text: `Lunch ${'x'.repeat(300)}`, ts: '1735.1' });

        expect(envelope.subject?.title).toHaveLength(120);
        expect(envelope.subject?.title?.startsWith('Lunch xxx')).toBe(true);
    });

    it('keeps long and odd values inside what can be stored', () => {
        const envelope = envelopeOf(
            {
                subject: `a\0b${'s'.repeat(900)}`,
                text: 't'.repeat(9_000),
                url: 'javascript:alert(1)',
                from: 'f'.repeat(900),
            },
            { deliveryId: 'd'.repeat(300) },
        );

        expect(envelope.subject?.title).toHaveLength(500);
        expect(envelope.subject?.title?.startsWith('abs')).toBe(true);
        expect(envelope.payload.text).toHaveLength(4_000);
        expect(envelope.actor?.name).toHaveLength(200);
        expect(envelope.sourceEventId).toHaveLength(200);
        expect(envelope.subject?.externalId).toHaveLength(200);
        expect(envelope.sourceUrl).toBeUndefined();
    });

    it.each([[undefined], [null], ['text'], [[]], [{}]])(
        'is still an event when the payload is %p',
        (data) => {
            const envelope = envelopeOf(data, { timestamp: undefined });

            expect(envelope.subject).toEqual({ type: 'gmail', externalId: 'msg_1' });
            expect(Number.isNaN(Date.parse(envelope.occurredAt))).toBe(false);
        },
    );
});
