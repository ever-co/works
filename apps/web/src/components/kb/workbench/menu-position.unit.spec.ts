import { describe, expect, it } from 'vitest';
import { menuStart } from './menu-position';

describe('menuStart', () => {
    it('stays at the pointer while the menu fits behind it', () => {
        expect(menuStart(100, 325, 900)).toBe(100);
        expect(menuStart(567, 325, 900)).toBe(567);
    });

    it('moves back as far as it takes to end inside the window', () => {
        expect(menuStart(781, 325, 900)).toBe(567);
    });

    it('starts at the edge when the menu is larger than the window', () => {
        expect(menuStart(200, 325, 300)).toBe(8);
    });
});
