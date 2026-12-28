import { describe, expect, it } from 'vitest';
import { passwordStateOf } from './password-state';

describe('passwordStateOf', () => {
    it.each([
        ['an account with a password', { hasPassword: true }, 'set'],
        ['an API that does not say', { registrationProvider: 'github' }, 'set'],
        ['GitHub sign-up', { hasPassword: false, registrationProvider: 'github' }, 'missing'],
        [
            'a temporary account',
            { hasPassword: false, isAnonymous: true, registrationProvider: 'anonymous' },
            'temporary',
        ],
        [
            'a demo account',
            { hasPassword: false, isAnonymous: true, registrationProvider: 'demo' },
            'demo',
        ],
    ])('%s', (_name, profile, state) => {
        expect(passwordStateOf(profile)).toBe(state);
    });
});
