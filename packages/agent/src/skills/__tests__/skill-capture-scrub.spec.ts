import { scrubRunText } from '../skill-capture-scrub';

describe('scrubRunText', () => {
    it.each([
        ['an e-mail address', 'Wrote to omar@example.com today', 'Wrote to [email] today'],
        ['a phone number', 'Call +1 (555) 010-9988 now', 'Call [number] now'],
        ['a card number', 'Paid with 4111 1111 1111 1111.', 'Paid with [number].'],
        [
            'a number next to a date',
            'On 2026-12-28 41111111 was charged',
            'On [number] was charged',
        ],
        ['an address on the network', 'Host 192.168.10.20 answered', 'Host [address] answered'],
        [
            'who asked for a page',
            'Opened https://omar:pw@shop.example.com/orders?token=abc#me',
            'Opened https://shop.example.com/orders',
        ],
    ])('takes out %s', (_what, text, expected) => {
        expect(scrubRunText(text)).toBe(expected);
    });

    it.each([
        'Refund within 14 days of 2026-12-28',
        'Run send_weekly_report_2026 first',
        'Between 2026-12-01 and 2026-12-28',
    ])('keeps "%s"', (text) => {
        expect(scrubRunText(text)).toBe(text);
    });
});
