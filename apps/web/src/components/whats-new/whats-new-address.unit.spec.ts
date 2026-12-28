import { describe, expect, it } from 'vitest';
import { isEntrySlug, readWhatsNewView, whatsNewEntryHref } from './whats-new-address';

describe("the address of the What's new page", () => {
    it('opens every update without a filter', () => {
        expect(readWhatsNewView(undefined, undefined)).toEqual({ category: null, entry: null });
    });

    it('opens the filter a link names, and every update for one it does not know', () => {
        expect(readWhatsNewView('costs', null).category).toBe('costs');
        expect(readWhatsNewView('weather', null).category).toBeNull();
    });

    it('drops the filter for a link to one update, so the filter cannot hide it', () => {
        expect(readWhatsNewView('costs', 'cap-what-an-agent-spends')).toEqual({
            category: null,
            entry: 'cap-what-an-agent-spends',
        });
    });

    it('builds a link that names no Organization', () => {
        expect(whatsNewEntryHref('cap-what-an-agent-spends')).toBe(
            '/whats-new?entry=cap-what-an-agent-spends',
        );
    });

    it('knows what cannot be an update', () => {
        expect(isEntrySlug('cap-what-an-agent-spends')).toBe(true);
        expect(isEntrySlug('../../etc')).toBe(false);
    });
});
