import { BudgetExceededException } from '../../budgets/budget-exceeded.exception';
import {
    modelCallFailureCode,
    runFailureCodeOf,
    timeLimitReachedMessage,
} from '../run-failure-code';

/** A run of ten minutes under a limit of an hour, unless a case says otherwise. */
function codeOf(
    errorMessage: string | null,
    facts: { ranForMs?: number | null; timeLimitSeconds?: number | null } = {},
) {
    return runFailureCodeOf({ errorMessage, ranForMs: 600_000, timeLimitSeconds: 3600, ...facts });
}

const accountCap = new BudgetExceededException({
    workId: null,
    scope: 'account',
    currentSpendCents: 5120,
    capCents: 5000,
    currency: 'usd',
});

describe('runFailureCodeOf', () => {
    it.each([
        ['Budget exceeded', 'budget-stop'],
        ['Monthly budget cap reached for anthropic', 'budget-stop'],
        [accountCap.message, 'budget-stop'],
        ['The spend of your account could not be read and its monthly cap', 'budget-stop'],
        ['Insufficient credits: 0 left', 'credits-exhausted'],
        ['app_work_tool_policy: this Task may not deploy', 'guardrail-refusal'],
        ['stuck-timeout: no worker checkpoint for 360m', 'swept-stale'],
        ['Lease expired', 'swept-stale'],
        ['The server restarted while the Agent was working.', 'swept-stale'],
        ['Workspace provisioning failed: clone refused', 'tool-error'],
        ['Quality gate execution failed: no such file', 'tool-error'],
        ['429 insufficient_quota', 'provider-error'],
    ])('sorts "%s" as %s', (message, code) => {
        expect(codeOf(message)).toBe(code);
    });

    it.each([
        ['Something nobody has seen before'],
        ['Tool loop hit cap (10 iterations) without a stop (finishReason=null).'],
        [''],
        [null],
    ])('says unknown for %p', (message) => {
        expect(codeOf(message)).toBe('unknown');
    });

    it('is the time limit only when the run had one and used it up', () => {
        const message = timeLimitReachedMessage(3600);

        expect(codeOf(message, { ranForMs: 3_600_000 })).toBe('timeout');
        expect(codeOf(message, { ranForMs: 3_599_000 })).toBe('unknown');
        expect(codeOf(message, { ranForMs: 3_600_000, timeLimitSeconds: null })).toBe('unknown');
        expect(codeOf(message, { ranForMs: null })).toBe('unknown');
    });

    it('does not take a request that timed out inside a run for the time limit', () => {
        const message = 'Trigger internal API request timed out after 45000ms';

        expect(codeOf(message)).toBe('unknown');
        expect(codeOf(message, { ranForMs: 9_000_000 })).toBe('unknown');
    });

    it('does not trust one of its own sentences inside a longer text', () => {
        expect(codeOf('The page says: Budget exceeded')).toBe('unknown');
    });
});

describe('modelCallFailureCode', () => {
    it('is the provider unless the text says otherwise', () => {
        expect(modelCallFailureCode('503 Service Unavailable')).toBe('provider-error');
        expect(modelCallFailureCode('Insufficient credits: 0 left')).toBe('credits-exhausted');
        expect(modelCallFailureCode(accountCap.message)).toBe('budget-stop');
    });
});
