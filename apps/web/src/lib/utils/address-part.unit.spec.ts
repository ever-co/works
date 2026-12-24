import { describe, expect, it } from 'vitest';
import {
    decodeAddressPart,
    decodeAddressPath,
    encodeAddressPart,
    encodeAddressPath,
} from './address-part';

const NAMES = [
    'maps/europe',
    'what?',
    'c#',
    '100%',
    'a b',
    'メモ',
    '...',
    '../maps',
    '%2e%2e',
    '-',
];

function pathOf(part: string): string {
    return new URL(`https://api.example.com/works/w/comparisons/${part}`).pathname;
}

describe('encodeAddressPart', () => {
    it.each(NAMES)('keeps "%s" one part of the address', (name) => {
        const parts = pathOf(encodeAddressPart(name)).split('/');

        expect(parts).toHaveLength(5);
        expect(decodeURIComponent(parts[4])).toBe(name);
    });

    it.each(['.', '..'])('refuses "%s"', (name) => {
        expect(() => encodeAddressPart(name)).toThrow(`"${name}" cannot be part of an address`);
    });

    it('takes a number', () => {
        expect(encodeAddressPart(42)).toBe('42');
    });
});

describe('decodeAddressPart', () => {
    it.each(NAMES)('gives "%s" back', (name) => {
        expect(decodeAddressPart(encodeURIComponent(name))).toBe(name);
    });

    it('leaves a value alone that is not encoded', () => {
        expect(decodeAddressPart('100%')).toBe('100%');
    });
});

describe('decodeAddressPath', () => {
    it.each([
        [['brand', 'voice.md'], 'brand/voice.md'],
        [['brand', '%C3%9Cber%20uns.md'], 'brand/Über uns.md'],
        [['brand', '100%25.md'], 'brand/100%.md'],
        [['brand', '100%.md'], 'brand/100%.md'],
        [['brand', '100%2525.md'], 'brand/100%25.md'],
    ])('reads %j once', (parts, path) => {
        expect(decodeAddressPath(parts)).toBe(path);
    });

    it.each(['', '.', '..', '%2e', '%2e%2e', '%2E%2E'])('leaves out the part "%s"', (part) => {
        expect(decodeAddressPath(['brand', part, 'voice.md'])).toBe('brand/voice.md');
        expect(decodeAddressPath([part])).toBe('');
    });

    it.each(['%2e%2e%2fvoice.md', 'a%2Fb.md', '..%5Cvoice.md', 'a\\b.md'])(
        'gives no path when "%s" hides a slash',
        (part) => {
            expect(decodeAddressPath(['brand', part])).toBe('');
        },
    );
});

describe('encodeAddressPath', () => {
    it.each([
        'brand/voice.md',
        'brand/Über uns.md',
        'brand/100%.md',
        'brand/what?.md',
        'c#/a b.md',
    ])('gives a link that leads to "%s"', (path) => {
        const link = new URL(`https://app.example.com/kb/${encodeAddressPath(path)}`);

        expect(link.search + link.hash).toBe('');
        expect(decodeAddressPath(link.pathname.split('/').slice(2))).toBe(path);
    });
});
