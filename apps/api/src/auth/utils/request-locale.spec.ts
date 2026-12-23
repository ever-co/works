import { readRequestLocale } from './request-locale';

describe('readRequestLocale', () => {
    it('reads the language the web app sent', () => {
        expect(readRequestLocale({ 'x-ever-locale': 'de' })).toBe('de');
        expect(readRequestLocale({ 'x-ever-locale': 'pt-BR' })).toBe('pt');
        expect(readRequestLocale({ 'x-ever-locale': ['ar', 'de'] })).toBe('ar');
    });

    it('answers null when a client sends no language or one that is not ours', () => {
        expect(readRequestLocale({})).toBeNull();
        expect(readRequestLocale(undefined)).toBeNull();
        expect(readRequestLocale(null)).toBeNull();
        expect(readRequestLocale({ 'x-ever-locale': 'xx' })).toBeNull();
        expect(readRequestLocale({ 'x-ever-locale': '' })).toBeNull();
        expect(readRequestLocale({ 'accept-language': 'de-DE,de;q=0.9' })).toBeNull();
    });
});
