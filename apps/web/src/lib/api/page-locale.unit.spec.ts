import { describe, expect, it } from 'vitest';
import { pageLocaleOf } from './page-locale';

describe('pageLocaleOf', () => {
    it('takes the language next-intl resolved for the page', () => {
        const headers = new Headers({ 'x-next-intl-locale': 'de', cookie: 'NEXT_LOCALE=fr' });

        expect(pageLocaleOf(headers)).toBe('de');
    });

    it('falls back to the language cookie on a route the middleware does not see', () => {
        const headers = new Headers({ cookie: 'theme=dark; NEXT_LOCALE=ar; other=1' });

        expect(pageLocaleOf(headers)).toBe('ar');
    });

    it('sends none when neither names one of our languages', () => {
        expect(pageLocaleOf(new Headers())).toBeNull();
        expect(
            pageLocaleOf(new Headers({ 'x-next-intl-locale': 'xx', cookie: 'NEXT_LOCALE=zz' })),
        ).toBeNull();
    });

    it('ignores an unknown header value and still reads a known cookie', () => {
        const headers = new Headers({ 'x-next-intl-locale': '<script>', cookie: 'NEXT_LOCALE=he' });

        expect(pageLocaleOf(headers)).toBe('he');
    });

    it('sends none for a language cookie that cannot be decoded, instead of failing the request', () => {
        const headers = new Headers({ cookie: 'NEXT_LOCALE=%' });

        expect(pageLocaleOf(headers)).toBeNull();
    });
});
