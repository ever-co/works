import {
    accountCooldownMs,
    accountRefusalOf,
    isCredentialRejection,
} from '../model-routing.signals';

describe('accountRefusalOf', () => {
    const reasonOf = (error: unknown) => accountRefusalOf(error)?.reason ?? null;

    it('reads a refused key, a used-up balance and too many requests', () => {
        expect(reasonOf({ status: 401 })).toBe('credential');
        expect(reasonOf({ status: 400, message: '400 API key not valid.' })).toBe('credential');
        expect(reasonOf({ status: 402 })).toBe('balance');
        expect(reasonOf({ status: 429 })).toBe('rate_limited');
        expect(reasonOf({ status: 429, code: 'insufficient_quota' })).toBe('balance');
        expect(reasonOf({ status: 400, message: 'Your credit balance is too low.' })).toBe(
            'balance',
        );
        expect(reasonOf({ message: 'wrapped', cause: { status: 402 } })).toBe('balance');
    });

    it('says nothing about the account for a wrong request, an outage or a refused text', () => {
        expect(reasonOf({ status: 400, message: 'Unknown parameter: temperature' })).toBeNull();
        expect(reasonOf({ status: 503 })).toBeNull();
        expect(reasonOf(new Error('The operation timed out'))).toBeNull();
        const flagged = { status: 403, error: { message: 'Your input was flagged for violence.' } };
        expect(reasonOf(flagged)).toBeNull();
        expect(isCredentialRejection(flagged)).toBe(false);
    });

    it('waits as long as the provider asks, half an hour at most', () => {
        const limited = (headers: unknown) => accountRefusalOf({ status: 429, headers })!;
        expect(accountCooldownMs(limited({ 'retry-after': '20' }))).toBe(20_000);
        expect(accountCooldownMs(limited(new Headers({ 'retry-after': '7200' })))).toBe(1_800_000);
        expect(accountCooldownMs(limited({}))).toBe(60_000);
        expect(accountCooldownMs(accountRefusalOf({ status: 402 })!)).toBe(1_800_000);
    });
});
