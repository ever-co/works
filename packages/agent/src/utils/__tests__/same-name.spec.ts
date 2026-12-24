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
        ["Rock 'n' Roll", 'Rock ´n´ Roll'],
        ["Rock 'n' Roll", 'Rock ʼnʼ Roll'],
        ['𝐀𝐈 Writer', 'AI Writer'],
    ])('takes "%s" and "%s" for one', (one, other) => {
        expect(isSameName(one, other)).toBe(true);
    });

    it.each([
        ['C', 'C++'],
        ['C++', 'C#'],
        ['Version 1.2', 'Version 12'],
        ['Мій', 'Мии'],
        ['☕', '™'],
        ['10² Rooms', '102 Rooms'],
        ['½ Off', '12 Off'],
        ['①', '1'],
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
