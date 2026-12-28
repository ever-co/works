import { describe, expect, it } from 'vitest';
import { signInBrowser } from './sign-in-browser';

const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';

describe('signInBrowser', () => {
    it.each([
        '/auth/login',
        '/auth/verify-email',
        '/auth/ever-id/callback',
        '/oauth/github/callback?code=1',
    ])('names the browser of the visitor to %s', (endpoint) => {
        expect(signInBrowser(endpoint, new Headers({ 'user-agent': FIREFOX }))).toBe(FIREFOX);
    });

    it('names no browser to any other call', () => {
        const headers = new Headers({ 'user-agent': FIREFOX });

        expect(signInBrowser('/works/author/profile', headers)).toBeNull();
    });

    it('names none when the request has none', () => {
        expect(signInBrowser('/auth/login', new Headers())).toBeNull();
    });

    it('keeps to the length the session can store', () => {
        const headers = new Headers({ 'user-agent': 'a'.repeat(400) });

        expect(signInBrowser('/auth/login', headers)).toHaveLength(255);
    });
});
