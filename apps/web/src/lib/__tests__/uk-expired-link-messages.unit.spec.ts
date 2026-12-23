import { expect, it } from 'vitest';
import { rawText } from './locale-messages';

/** The Ukrainian texts said that the link itself "has passed"; what passes is its term. */
it.each(['auth.error.resetPassword.expiredToken', 'auth.error.verifyEmail.expiredToken'])(
    'says in Ukrainian that the term of the link is over: %s',
    (path) => {
        expect(rawText('uk', path)).toMatch(/^Термін дії посилання .+ минув\./);
    },
);
