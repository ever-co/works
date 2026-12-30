import { ConflictException, NotFoundException } from '@nestjs/common';
import { findTaxonomyEntry, isNameTaken } from '../taxonomy-entry';

const TOOLS = { id: 'tools', name: 'Tools' };
const NEW_NOTES = { id: '-', name: 'Новые заметки' };
const OLD_NOTES = { id: '-', name: 'Старые заметки' };
const MEMO = { id: '', name: 'メモ' };
const MAP = { id: '', name: '地図' };

describe('findTaxonomyEntry', () => {
    const entries = [TOOLS, NEW_NOTES, OLD_NOTES, MEMO, MAP];
    const find = (id: string, currentName?: unknown) =>
        entries[findTaxonomyEntry(entries, id, currentName, 'category')];

    it('needs only the id when one entry has it', () => {
        expect(find('tools')).toBe(TOOLS);
        expect(find('tools', 'A name from an older page')).toBe(TOOLS);
    });

    it.each([NEW_NOTES, OLD_NOTES])('finds "$name" by its name when the id is shared', (entry) => {
        expect(find('-', entry.name)).toBe(entry);
        expect(find('-', `  ${entry.name} `)).toBe(entry);
    });

    it.each([MEMO, MAP])('reaches "$name", whose id is empty', (entry) => {
        expect(find('-', entry.name)).toBe(entry);
        expect(find('', entry.name)).toBe(entry);
    });

    it('refuses to guess between entries that share the id', () => {
        expect(() => find('-')).toThrow(ConflictException);
        expect(() => find('-')).toThrow('Several categories have the id "-"');
        expect(() => find('-', ['Новые заметки'])).toThrow(ConflictException);
    });

    it('finds nothing for an unknown id or name', () => {
        expect(() => find('missing')).toThrow(NotFoundException);
        expect(() => find('missing', 'Tools')).toThrow(NotFoundException);
        expect(() => find('-', 'Tools')).toThrow('Category not found');
    });

    it('takes the first of two entries that are the same in id and name', () => {
        const twins = [
            { id: 'tools', name: 'Tools' },
            { id: 'tools', name: 'Tools' },
        ];
        expect(findTaxonomyEntry(twins, 'tools', undefined, 'tag')).toBe(0);
        expect(findTaxonomyEntry(twins, 'tools', 'Tools', 'tag')).toBe(0);
    });

    it('prefers the entry with exactly this id when a name exists twice', () => {
        const sameName = [
            { id: '', name: 'メモ' },
            { id: '-', name: 'メモ' },
        ];
        expect(findTaxonomyEntry(sameName, '-', 'メモ', 'collection')).toBe(1);
        expect(findTaxonomyEntry(sameName, '', 'メモ', 'collection')).toBe(0);
    });
});

describe('isNameTaken', () => {
    it('looks at the other entries, also at one with the same id', () => {
        expect(isNameTaken([NEW_NOTES, OLD_NOTES], 0, ' старые ЗАМЕТКИ ')).toBe(true);
        expect(isNameTaken([NEW_NOTES, OLD_NOTES], 0, 'Заметки')).toBe(false);
    });

    it('lets an entry keep its own name', () => {
        expect(isNameTaken([NEW_NOTES, OLD_NOTES], 0, 'новые заметки')).toBe(false);
    });
});
