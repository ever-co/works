import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    menuButtonHiddenFrom,
    screenIsDesktop,
    searchIconHiddenFrom,
    sidebarPositionClasses,
    toggledSidebarOpen,
} from './sidebar-open';

describe('the dashboard side menu before anyone opens or closes it', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('stays off a narrow screen and stands beside the page from lg', () => {
        expect(sidebarPositionClasses(null, false)).toBe('-start-80 lg:start-0');
        expect(sidebarPositionClasses(null, true)).toBe('-start-80 lg:start-0');
    });

    it('opens on a phone and closes on a wide screen at the first tap', () => {
        expect(toggledSidebarOpen(null, false)).toBe(true);
        expect(toggledSidebarOpen(null, true)).toBe(false);
    });

    it('keeps the menu button below lg and the search icon below lg', () => {
        expect(menuButtonHiddenFrom(null)).toBe('lg:hidden');
        expect(searchIconHiddenFrom(null)).toBe('lg:hidden');
    });

    it('counts a screen without media queries as narrow', () => {
        vi.stubGlobal('matchMedia', undefined);
        expect(screenIsDesktop()).toBe(false);
    });
});

describe('the dashboard side menu once a person chose', () => {
    it('places an open menu over a narrow page', () => {
        expect(sidebarPositionClasses(true, false)).toBe('start-0');
        expect(sidebarPositionClasses(true, true)).toBe('start-0');
    });

    it('pulls a closed menu out of the row by exactly its own width between lg and xl', () => {
        expect(sidebarPositionClasses(false, false)).toBe('-start-80 lg:-ms-60');
        expect(sidebarPositionClasses(false, true)).toBe('-start-80 lg:-ms-16');
    });

    it('toggles whatever the screen width', () => {
        expect(toggledSidebarOpen(true, false)).toBe(false);
        expect(toggledSidebarOpen(false, true)).toBe(true);
    });

    it('hides the header controls as before', () => {
        expect(menuButtonHiddenFrom(false)).toBe('xl:hidden');
        expect(searchIconHiddenFrom(true)).toBe('lg:hidden');
        expect(searchIconHiddenFrom(false)).toBe('xl:hidden');
    });
});
