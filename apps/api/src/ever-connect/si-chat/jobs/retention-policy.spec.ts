import { conversationRetention, type RetentionCheck } from './retention-policy';

const day = 86_400_000;
const start = Date.UTC(2024, 1, 29, 12);
const scope = { tenantId: 'tenant', organizationId: 'organization' };

// Simulate malformed stored fields at the runtime boundary without changing production types.
function storedField<T extends object>(row: T, field: keyof T, value: unknown) {
    return { ...row, [field]: value };
}

type PresentActivity = NonNullable<RetentionCheck['conversation']>;

function snapshot(elapsed = 365 * day): RetentionCheck & { conversation: PresentActivity } {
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
            const check = storedField(snapshot(), 'operatorDays', value);
            expect(conversationRetention(check)).toBe('undetermined');
        },
    );

    it.each([0, -1, 1.5, 30, 31, 731, NaN, Infinity, '1', true, undefined])(
        'requires a strictly shorter integer override or explicit inheritance, got %p',
        (value) => {
            const settings = storedField({ ...scope, retentionDays: null }, 'retentionDays', value);
            expect(conversationRetention({ ...snapshot(), operatorDays: 30, settings })).toBe(
                'undetermined',
            );
        },
    );

    it.each<keyof typeof scope>(['tenantId', 'organizationId'])(
        'requires the exact %s',
        (field) => {
            const check = snapshot();
            const settings = { ...scope, retentionDays: null, [field]: 'other' };
            expect(conversationRetention({ ...check, settings })).toBe('undetermined');
            for (const invalid of ['', ' ', null, undefined, 'a'.repeat(65), 'has.dot']) {
                const conversation = storedField(check.conversation, field, invalid);
                expect(
                    conversationRetention({
                        ...check,
                        conversation,
                        settings: storedField(settings, field, invalid),
                    }),
                ).toBe('undetermined');
            }
        },
    );

    it('accepts both identifier length boundaries and the supported separators', () => {
        const memberScope = { tenantId: 'Z', organizationId: 'a-_' + '8'.repeat(61) };
        const check = snapshot();
        const conversation = { ...check.conversation, ...memberScope };
        const settings = { ...memberScope, retentionDays: null };
        expect(conversationRetention({ ...check, conversation, settings })).toBe('due');
    });

    it('requires settings even if the default operator deadline has passed', () => {
        const { conversation, startedAt, finishedAt } = snapshot(366 * day);
        const missing = { conversation, startedAt, finishedAt };
        expect(conversationRetention(missing)).toBe('undetermined');
        expect(conversationRetention({ ...missing, settings: null })).toBe('undetermined');
        expect(conversationRetention({ ...missing, settings: undefined })).toBe('undetermined');
        const inherited = { ...scope, retentionDays: null };
        expect(conversationRetention({ ...missing, settings: inherited })).toBe('due');
    });

    it('requires a conversation row even when the policy and clocks are valid', () => {
        const { settings, startedAt, finishedAt } = snapshot();
        const missing = { settings, startedAt, finishedAt };
        expect(conversationRetention(missing)).toBe('undetermined');
        expect(conversationRetention({ ...missing, conversation: null })).toBe('undetermined');
        expect(conversationRetention({ ...missing, conversation: undefined })).toBe('undetermined');
        for (const value of [42, {}, 'invalid']) {
            const malformed = storedField(snapshot(), 'conversation', value);
            expect(conversationRetention(malformed)).toBe('undetermined');
        }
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
            expect(conversationRetention(storedField(check, 'startedAt', input))).toBe(
                'undetermined',
            );
            expect(conversationRetention(storedField(check, 'finishedAt', input))).toBe(
                'undetermined',
            );
            const fields: (keyof PresentActivity)[] = ['lastMessageAt', 'latestMessageAt'];
            for (const field of fields) {
                const conversation = storedField(check.conversation, field, input);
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

    it('accepts a deadline exactly at the Date limit', () => {
        const limit = 8_640_000_000_000_000;
        const conversation = { ...scope, latestMessageAt: limit - day, lastMessageAt: null };
        expect(
            conversationRetention({
                ...snapshot(),
                conversation,
                startedAt: limit,
                finishedAt: limit,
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
