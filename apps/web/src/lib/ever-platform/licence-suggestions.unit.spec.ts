import { beforeEach, describe, expect, it } from 'vitest';
import type { EverLicenceSummaryView } from '@ever-works/contracts';
import {
    connectCardStorageKey,
    connectSuggestionOf,
    connectionSectionHref,
    readStored,
    writeStored,
} from './licence-suggestions';

/**
 * What the browser keeps for the suggestion of a self-hosted installation, and
 * who gets it.
 */
function summary(overrides: Partial<EverLicenceSummaryView> = {}): EverLicenceSummaryView {
    return {
        selfHosted: true,
        connected: false,
        licence: null,
        members: { used: 31, covered: null },
        state: 'not_connected',
        connectAction: 'connect',
        links: {
            connect: '/settings/ever-platform',
            addMembers: 'https://app.ever.co',
            pricing: 'https://ever.works/pricing',
        },
        ...overrides,
    };
}

const licensed = () =>
    summary({
        connected: true,
        licence: { ids: ['EVER-WORKS-SB-1A2B3C4D'], planCode: 'business', tier: 'paid' },
        state: 'covered',
        connectAction: 'none',
    });

describe('storage', () => {
    beforeEach(() => window.localStorage.clear());

    it('keys are per person', () => {
        expect(connectCardStorageKey('u1')).not.toBe(connectCardStorageKey('u2'));
    });

    it('reads back what was written, and null when there is nothing', () => {
        expect(readStored('k')).toBeNull();
        writeStored('k', 'v');
        expect(readStored('k')).toBe('v');
    });
});

describe('connectSuggestionOf', () => {
    it('a platform administrator who can connect: the card', () => {
        expect(connectSuggestionOf(summary(), 'u1')).toEqual({
            userId: 'u1',
            href: '/settings/ever-platform',
            needsOperator: false,
        });
    });

    it('the module is not loaded: the card, saying the operator switches it on', () => {
        expect(
            connectSuggestionOf(summary({ connectAction: 'enable_module' }), 'u1'),
        ).toMatchObject({
            needsOperator: true,
        });
    });

    it('nobody else gets a card', () => {
        expect(connectSuggestionOf(null, 'u1')).toBeNull();
        expect(connectSuggestionOf(summary(), null)).toBeNull();
        expect(connectSuggestionOf(summary({ connectAction: 'ask_admin' }), 'u1')).toBeNull();
        expect(connectSuggestionOf(licensed(), 'u1')).toBeNull();
    });
});

describe('where a suggestion leads', () => {
    it('always a path inside this installation', () => {
        expect(connectionSectionHref(summary())).toBe('/settings/ever-platform#connection');
        expect(connectionSectionHref(null)).toBe('/settings/ever-platform#connection');
    });

    it.each(['https://app.ever.co', '//app.ever.co', '/\\app.ever.co', 'javascript:alert(1)', ''])(
        'an address that is not an in-app path (%j) is never used',
        (connect) => {
            const tampered = summary({
                links: {
                    connect,
                    addMembers: 'https://app.ever.co',
                    pricing: 'https://ever.works/pricing',
                },
            });
            expect(connectionSectionHref(tampered)).toBe('/settings/ever-platform#connection');
            expect(connectSuggestionOf(tampered, 'u1')?.href).toBe('/settings/ever-platform');
        },
    );
});
