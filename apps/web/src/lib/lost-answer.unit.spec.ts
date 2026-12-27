import { describe, expect, it } from 'vitest';
import { hiddenServerError } from './__tests__/hidden-server-error';
import { gatewayPageError, outdatedPageError } from './__tests__/unanswered-action';
import { isLostAnswer, lostAnswerTextKey } from './lost-answer';
import { NoAnswerError } from './no-answer-error';

const withDigest = (digest: string) => Object.assign(new Error('hidden'), { digest });

describe('lostAnswerTextKey', () => {
    it.each([
        ['the connection is lost', new TypeError('Failed to fetch'), 'noAnswer'],
        ['a gateway answered with its own page', gatewayPageError(), 'noAnswer'],
        ['a gateway answered with a text', new Error('no healthy upstream'), 'noAnswer'],
        ['the web app got no answer itself', withDigest('NO_ANSWER'), 'noAnswer'],
        ['the same in a development build', new NoAnswerError('x', null), 'noAnswer'],
        ['the action failed on the server', withDigest('2213437392'), 'serverFailed'],
        ['the same as React hides it', hiddenServerError(), 'serverFailed'],
    ])('%s', (_reason, error, key) => {
        expect(lostAnswerTextKey(error, true)).toBe(key);
        expect(lostAnswerTextKey(error, false)).toBe(`${key}ToChange`);
    });

    it('asks to reload a page that is older than the web app', () => {
        expect(lostAnswerTextKey(outdatedPageError(), true)).toBe('outdatedPage');
        expect(lostAnswerTextKey(outdatedPageError(), false)).toBe('outdatedPage');
    });
});

describe('isLostAnswer', () => {
    it('is false for every answer of an action', () => {
        expect(isLostAnswer({ success: false, error: 'Name is required' })).toBe(false);
        expect(isLostAnswer(null)).toBe(false);
        expect(isLostAnswer(undefined)).toBe(false);
        expect(isLostAnswer(true)).toBe(false);
    });
});
