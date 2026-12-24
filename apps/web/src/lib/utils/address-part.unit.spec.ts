import { describe, expect, it } from 'vitest';
import { decodeAddressPart, encodeAddressPart } from './address-part';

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
