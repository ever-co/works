import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { rawText } from '@/lib/__tests__/locale-messages';

vi.mock('next-intl', async (importOriginal) => {
    const original = await importOriginal<typeof import('next-intl')>();
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        ...original,
        useTranslations: (namespace: string) =>
            original.createTranslator({
                locale: 'pl',
                messages: localeMessages('pl'),
                namespace: namespace as 'api.errors',
            }),
    };
});

import { answerOfThrownError, useFailedAnswerText } from './use-failed-answer-text';

const FALLBACK = 'Nie udało się przesłać pliku';
const FAILED = rawText('pl', 'api.errors.serverFailed');
const FAILED_LOOK_FIRST = rawText('pl', 'api.errors.serverFailedToChange');
const TRY_AGAIN = rawText('pl', 'api.errors.noAnswer');
const LOOK_FIRST = rawText('pl', 'api.errors.noAnswerToChange');

function textFor(status: number, body: unknown, changesNothing?: boolean): string {
    const { result } = renderHook(() => useFailedAnswerText());
    return result.current({ status, body }, { fallback: FALLBACK, changesNothing });
}

describe('useFailedAnswerText', () => {
    const unexpected = { statusCode: 500, message: 'Internal server error' };

    it('says in the page language that the server failed', () => {
        expect(textFor(500, unexpected)).toBe(FAILED_LOOK_FIRST);
        expect(textFor(500, unexpected, true)).toBe(FAILED);
    });

    it.each([502, 503, 504])(
        'says after the page of a gateway (%i) that no answer came',
        (status) => {
            expect(textFor(status, null)).toBe(LOOK_FIRST);
            expect(textFor(status, null, true)).toBe(TRY_AGAIN);
        },
    );

    it.each([
        ['no readable body', null],
        ['no message', { error: 'Upload failed' }],
    ])('says that the server failed after a 500 with %s', (_case, body) => {
        expect(textFor(500, body)).toBe(FAILED_LOOK_FIRST);
        expect(textFor(500, body, true)).toBe(FAILED);
    });

    it('says after a lost connection that no answer came', () => {
        expect(textFor(0, undefined)).toBe(LOOK_FIRST);
    });

    it('asks to look first when the answer to a change that worked cannot be read', () => {
        expect(textFor(201, undefined)).toBe(FAILED_LOOK_FIRST);
    });

    it.each([
        [409, 'The run already has a live terminal session'],
        [503, 'Terminal sessions are disabled on this install'],
        [500, 'The storage is full'],
    ])('keeps the reason of an answer with status %i', (status, message) => {
        expect(textFor(status, { message })).toBe(message);
    });

    it('says in the page language that too many requests came', () => {
        const limit = 'ThrottlerException: Too Many Requests';
        const tooMany = rawText('pl', 'anonymousAccount.save.errors.tooManyAttempts');
        expect(textFor(429, { message: limit })).toBe(tooMany);
    });

    it('keeps the reason of a route with a limit of its own', () => {
        const reason = 'You can start 3 runs an hour';
        expect(textFor(429, { message: reason })).toBe(reason);
    });

    it.each([null, {}, { message: '' }])("uses the page's own text for a limit with %j", (body) => {
        expect(textFor(429, body)).toBe(FALLBACK);
    });

    it('shows every reason of an answer with several', () => {
        expect(textFor(400, { message: ['kind is unknown', 'file is empty'] })).toBe(
            'kind is unknown, file is empty',
        );
    });

    it.each([
        ['no body', null],
        ['no message', { error: 'Upload failed' }],
        ['an empty message', { message: '' }],
    ])("shows the page's own text for a refusal with %s", (_case, body) => {
        expect(textFor(413, body)).toBe(FALLBACK);
    });
});

describe('answerOfThrownError', () => {
    function textForThrown(error: unknown): string {
        const { status, body } = answerOfThrownError(error);
        return textFor(status, body);
    }

    it('takes a lost connection and a passed time limit as no answer', () => {
        expect(textForThrown(new TypeError('Failed to fetch'))).toBe(LOOK_FIRST);
        expect(textForThrown(new DOMException('signal timed out', 'TimeoutError'))).toBe(
            LOOK_FIRST,
        );
    });

    it('takes a success that could not be read as a failure of the server', () => {
        expect(textForThrown(new SyntaxError('Unexpected end of JSON input'))).toBe(
            FAILED_LOOK_FIRST,
        );
    });
});
