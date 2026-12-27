import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    forgetFirstRun,
    keepRunForNextAccount,
    readFirstRun,
    saveFirstRun,
    updateFirstRun,
    type FirstRun,
} from './first-run-memory';

const RUN: FirstRun = {
    accountId: 'u-1',
    prompt: 'AI robots directory',
    kind: 'directory',
    correlationId: 'abcdef1234',
};

describe('the first run a tab keeps', () => {
    beforeEach(() => sessionStorage.clear());
    afterEach(() => vi.restoreAllMocks());

    it('gives the account its own run back, with later changes', () => {
        saveFirstRun(RUN);
        updateFirstRun({ tried: true, startedAt: '2026-12-24T20:00:00.000Z' });
        updateFirstRun({ startedAt: undefined });

        expect(readFirstRun('u-1')).toEqual({ ...RUN, tried: true });
    });

    it('never shows the run to another account, and removes it', () => {
        saveFirstRun(RUN);

        expect(readFirstRun('u-2')).toBeNull();
        expect(sessionStorage).toHaveLength(0);
    });

    it('hands the prompt of the address to the account that signs up next, and to no other', () => {
        const address = 'https://app.example.com/en/onboarding#prompt=AI%20robots%20directory';
        keepRunForNextAccount(new URL(`${address}&corrId=abcdef1234&type=directory`) as never);

        expect(readFirstRun('u-1')).toEqual(RUN);
        expect(readFirstRun('u-2')).toBeNull();
    });

    it('hands the note of the attached files on with the prompt', () => {
        const address = 'https://app.example.com/onboarding#prompt=Blog&corrId=abcdef1234';
        keepRunForNextAccount(new URL(`${address}&files=body.signature`) as never);

        expect(readFirstRun('u-1')?.filesNote).toBe('body.signature');
    });

    it('keeps nothing for the next account when the address has no prompt', () => {
        keepRunForNextAccount(new URL('https://app.example.com/onboarding') as never);

        expect(sessionStorage).toHaveLength(0);
    });

    it('is empty after it was forgotten, and a change does not bring it back', () => {
        saveFirstRun(RUN);
        forgetFirstRun();
        updateFirstRun({ tried: true });

        expect(readFirstRun('u-1')).toBeNull();
    });

    it.each(['not json', 'null', '{}', '{"accountId":"u-1","prompt":""}'])(
        'reads %s as nothing',
        (stored) => {
            sessionStorage.setItem('ew_onboarding_first_run', stored);

            expect(readFirstRun('u-1')).toBeNull();
        },
    );

    it('does without the store where the browser refuses it', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('Quota', 'QuotaExceededError');
        });

        expect(() => saveFirstRun(RUN)).not.toThrow();
        expect(readFirstRun('u-1')).toBeNull();
    });
});
