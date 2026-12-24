import { isSameName, plainName } from '../same-name';

describe('isSameName', () => {
    it.each([
        ['Next.js', 'NextJS'],
        ['Acme, Inc.', 'acme inc'],
        ['Café', 'Cafe'],
        ['Отчёт', 'Отчет'],
        ['ＡＩ ２', 'AI 2'],
        ['Atlas™', 'Atlas'],
        ['メモ!', 'メモ'],
        ['ガイド', 'ガイド'.normalize('NFD')],
        ['☕', '☕'],
    ])('takes "%s" and "%s" for one', (one, other) => {
        expect(isSameName(one, other)).toBe(true);
    });

    it.each([
        ['C', 'C++'],
        ['C++', 'C#'],
        ['Version 1.2', 'Version 12'],
        ['Мій', 'Мии'],
        ['☕', '™'],
    ])('keeps "%s" and "%s" apart', (one, other) => {
        expect(isSameName(one, other)).toBe(false);
    });
});

describe('plainName', () => {
    it('is empty for a name of signs, and for none', () => {
        expect(plainName('☕ !')).toBe('');
        expect(plainName(undefined)).toBe('');
    });
});
