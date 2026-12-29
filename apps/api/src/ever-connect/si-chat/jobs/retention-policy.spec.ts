import { conversationRetention, type RetentionCheck } from './retention-policy';

const day = 86_400_000;
const start = Date.UTC(2024, 1, 29, 12);
const scope = { tenantId: 'tenant', organizationId: 'organization' };

function snapshot(elapsed = 365 * day): RetentionCheck {
    return {
        settings: { ...scope, retentionDays: null },
        conversation: { ...scope, lastMessageAt: start, latestMessageAt: start },
        startedAt: start + elapsed,
        finishedAt: start + elapsed,
    };
}

describe('SI conversation retention eligibility', () => {
    it('uses elapsed days since the last message, including the exact cutoff', () => {
        expect(conversationRetention(snapshot(365 * day - 1))).toBe('retain');
        expect(conversationRetention(snapshot())).toBe('due');
        expect(conversationRetention(snapshot(365 * day + 1))).toBe('due');
    });

    it.each([1, 365, 730])('respects %i operator days with no override', (operatorDays) => {
        expect(conversationRetention({ ...snapshot(operatorDays * day - 1), operatorDays })).toBe(
            'retain',
        );
        expect(conversationRetention({ ...snapshot(operatorDays * day), operatorDays })).toBe(
            'due',
        );
    });

    it('applies the shorter organization setting without changing another conversation', () => {
        const check = snapshot(day);
        const settings = { ...scope, retentionDays: 1 };
        expect(conversationRetention({ ...check, settings })).toBe('due');
        expect(conversationRetention(check)).toBe('retain');
    });

    it.each([0, -1, 1.5, 731, NaN, Infinity, '30', true, null])(
        'refuses invalid operator days %p',
        (value) => {
            const check = { ...snapshot(), operatorDays: value as number };
            expect(conversationRetention(check)).toBe('undetermined');
        },
    );

    it.each([0, -1, 1.5, 30, 31, 731, NaN, Infinity, '1', true, undefined])(
        'requires a strictly shorter integer override or explicit inheritance, got %p',
        (value) => {
            const settings = { ...scope, retentionDays: value as number };
            expect(conversationRetention({ ...snapshot(), operatorDays: 30, settings })).toBe(
                'undetermined',
            );
        },
    );

    it.each(['tenantId', 'organizationId'] as const)('requires the exact %s', (field) => {
        const check = snapshot();
        const settings = { ...check.settings, [field]: 'other' };
        expect(conversationRetention({ ...check, settings })).toBe('undetermined');
        for (const invalid of ['', ' ', null, undefined]) {
            const conversation = { ...check.conversation, [field]: invalid };
            expect(
                conversationRetention({
                    ...check,
                    conversation,
                    settings: { ...settings, [field]: invalid },
                }),
            ).toBe('undetermined');
        }
    });

    it('never substitutes missing settings for an explicit organization policy', () => {
        const check: Partial<RetentionCheck> = { ...snapshot(), settings: undefined };
        expect(conversationRetention(check as RetentionCheck)).toBe('undetermined');
    });

    it('uses the last stored message when the activity column is null', () => {
        const check = snapshot();
        check.conversation.lastMessageAt = null;
        expect(conversationRetention(check)).toBe('due');
        check.conversation.latestMessageAt = null;
        expect(conversationRetention(check)).toBe('undetermined');
        check.conversation.lastMessageAt = start;
        expect(conversationRetention(check)).toBe('undetermined');
    });

    it('keeps a late append when the conversation activity timestamp is stale', () => {
        const check = snapshot();
        check.conversation.latestMessageAt = start + 1;
        expect(conversationRetention(check)).toBe('retain');
        check.conversation.latestMessageAt = check.startedAt + 1;
        expect(conversationRetention({ ...check, finishedAt: check.startedAt + 1 })).toBe('retain');
        expect(conversationRetention(check)).toBe('undetermined');
    });

    it('never advances eligibility past a later conversation touch', () => {
        const check = snapshot();
        check.conversation.lastMessageAt = start + 1;
        expect(conversationRetention(check)).toBe('retain');
    });

    it('measures at the start of the read and rejects clock rollback', () => {
        const check = snapshot();
        expect(conversationRetention({ ...check, startedAt: check.startedAt - 1 })).toBe('retain');
        expect(conversationRetention({ ...check, finishedAt: check.startedAt - 1 })).toBe(
            'undetermined',
        );
    });

    it.each([NaN, Infinity, -1, 1.5, undefined, '0', Number.MAX_SAFE_INTEGER + 1])(
        'refuses a missing or invalid clock %p',
        (input) => {
            const check = snapshot();
            const time = input as number;
            expect(conversationRetention({ ...check, startedAt: time })).toBe('undetermined');
            expect(conversationRetention({ ...check, finishedAt: time })).toBe('undetermined');
            for (const field of ['lastMessageAt', 'latestMessageAt']) {
                const conversation = { ...check.conversation, [field]: time };
                expect(conversationRetention({ ...check, conversation })).toBe('undetermined');
            }
        },
    );

    it('measures a valid message at epoch zero without treating it as absent', () => {
        const conversation = { ...scope, latestMessageAt: 0, lastMessageAt: null };
        expect(
            conversationRetention({
                ...snapshot(),
                conversation,
                startedAt: day,
                finishedAt: day,
                operatorDays: 1,
            }),
        ).toBe('due');
    });

    it('refuses a deadline beyond the representable date range', () => {
        const time = 8_640_000_000_000_000;
        const conversation = { ...scope, latestMessageAt: time, lastMessageAt: time };
        expect(
            conversationRetention({
                ...snapshot(),
                conversation,
                startedAt: time,
                finishedAt: time,
            }),
        ).toBe('undetermined');
    });
});
