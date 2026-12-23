import {
    EMAIL_LOCALES,
    intlLocaleOf,
    isRightToLeft,
    pickEmailLocale,
    toEmailLocale,
} from './email-locale';

describe('email-locale', () => {
    it('has the 21 languages of the web app, English first', () => {
        expect(EMAIL_LOCALES).toHaveLength(21);
        expect(EMAIL_LOCALES[0]).toBe('en');
    });

    it.each([
        ['de', 'de'],
        ['DE', 'de'],
        [' de ', 'de'],
        ['de-AT', 'de'],
        ['pt_BR', 'pt'],
        ['zh-Hans-CN', 'zh'],
        ['ar', 'ar'],
    ])('reads %j as %j', (value, expected) => {
        expect(toEmailLocale(value)).toBe(expected);
    });

    it.each([[''], ['xx'], ['english'], ['de;q=0.9'], [null], [undefined], [42], [['de']]])(
        'treats %j as no language',
        (value) => {
            expect(toEmailLocale(value)).toBeNull();
        },
    );

    it('takes the first candidate that is one of ours, else English', () => {
        expect(pickEmailLocale(null, 'xx', 'fr', 'de')).toBe('fr');
        expect(pickEmailLocale('ja', 'fr')).toBe('ja');
        expect(pickEmailLocale(undefined, '', 'klingon')).toBe('en');
        expect(pickEmailLocale()).toBe('en');
    });

    it('writes dates the American way in English, as before, and the local way elsewhere', () => {
        const day = new Date('2026-12-23T09:30:00.000Z');
        const write = (locale: (typeof EMAIL_LOCALES)[number]) =>
            new Intl.DateTimeFormat(intlLocaleOf(locale), {
                day: 'numeric',
                month: 'long',
                timeZone: 'UTC',
            }).format(day);
        expect(intlLocaleOf('en')).toBe('en-US');
        expect(write('en')).toBe('December 23');
        expect(write('de')).toBe('23. Dezember');
        expect(intlLocaleOf('pt')).toBe('pt');
    });

    it('writes Arabic and Hebrew from right to left, and nothing else', () => {
        const rightToLeft = EMAIL_LOCALES.filter((locale) => isRightToLeft(locale));
        expect(rightToLeft).toEqual(['ar', 'he']);
    });
});
