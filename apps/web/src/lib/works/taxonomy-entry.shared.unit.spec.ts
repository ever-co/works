import { describe, expect, it } from 'vitest';
import { taxonomyEntryKey, taxonomyEntryPath } from './taxonomy-entry.shared';

describe('taxonomyEntryKey', () => {
    it('is different for two entries that share an id', () => {
        const first = taxonomyEntryKey({ id: '-', name: 'Новые заметки' });
        const second = taxonomyEntryKey({ id: '-', name: 'Старые заметки' });
        expect(first).not.toBe(second);
    });
});

describe('taxonomyEntryPath', () => {
    it('is the id alone without a name', () => {
        expect(taxonomyEntryPath('developer-tools')).toBe('developer-tools');
    });

    it('carries the name, also with signs that mean something in an address', () => {
        const address = new URL(
            taxonomyEntryPath('tips-tricks', 'Tips & Tricks? #1'),
            'https://example.com/categories/',
        );
        expect(address.pathname).toBe('/categories/tips-tricks');
        expect(address.searchParams.get('currentName')).toBe('Tips & Tricks? #1');
    });

    it('refuses an id that no address can carry', () => {
        expect(() => taxonomyEntryPath('..', 'Maps')).toThrow('cannot be part of an address');
    });

    it('puts a dash where the id is empty', () => {
        const address = new URL(taxonomyEntryPath('', 'メモ'), 'https://example.com/categories/');
        expect(address.pathname).toBe('/categories/-');
        expect(address.searchParams.get('currentName')).toBe('メモ');
    });
});
