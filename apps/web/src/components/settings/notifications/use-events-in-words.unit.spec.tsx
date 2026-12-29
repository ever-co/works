import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import type { NotificationMatrixEventDto } from '@ever-works/contracts';
import { localeMessages, localeNames, readLocaleBundle } from '@/lib/__tests__/locale-messages';
import { useEventsInWords } from './use-events-in-words';

const CATALOGUE = resolve(
    process.cwd(),
    '../../packages/agent/src/notifications/core-event-catalogue.ts',
);

/** Each event of the platform with the lines that describe it, read from the source of the API. */
function catalogueRows(): [key: string, lines: string][] {
    const source = readFileSync(CATALOGUE, 'utf8');
    const rows = source.matchAll(/\n {8}key: '(\w+)',([\s\S]*?)\n {4}\}/g);
    return [...rows].map((row) => [row[1], row[2]]);
}

type EventTexts = Record<string, { title: string; description: string }>;

function eventTexts(locale: string): EventTexts {
    const bundle = readLocaleBundle(locale) as unknown as ReturnType<typeof localeMessages>;
    return bundle['notifications-v2'].preferences.events;
}

function eventOf(over: Partial<NotificationMatrixEventDto>): NotificationMatrixEventDto {
    return {
        key: 'mission_blocked',
        group: 'needsYou',
        category: 'system',
        muteCategory: 'system',
        title: 'Words of the API',
        description: 'A sentence of the API.',
        alternativeSurface: null,
        urgent: true,
        source: 'core',
        pluginId: null,
        inAppLocked: false,
        emailGovernedByProfile: false,
        defaultTargets: ['in-app'],
        selectedTargets: ['in-app'],
        explicit: false,
        mutedUntil: null,
        muted: false,
        ...over,
    };
}

/** What Lukas, who uses the app in German, reads for this event. */
function readInGerman(over: Partial<NotificationMatrixEventDto>) {
    const events = [eventOf(over)];
    const wrapper = ({ children }: { children: ReactNode }) => (
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            {children}
        </NextIntlClientProvider>
    );
    return renderHook(() => useEventsInWords(events), { wrapper }).result.current[0];
}

describe('the notification events in words', () => {
    it.each(localeNames())('names and describes every event of the platform in %s', (locale) => {
        const keys = catalogueRows().map(([key]) => key);
        expect(keys).toContain('digest_ready');

        const texts = eventTexts(locale);
        expect(Object.keys(texts).sort()).toEqual([...keys].sort());
        for (const key of keys) {
            expect(texts[key].title, key).not.toBe('');
            expect(texts[key].description, key).not.toBe('');
        }
    });

    it('says in English what the API says', () => {
        const texts = eventTexts('en');
        for (const [key, lines] of catalogueRows()) {
            expect(lines).toContain(texts[key].title);
            expect(lines).toContain(texts[key].description);
        }
    });

    it('shows an event of the platform in the language of the page', () => {
        const event = readInGerman({ key: 'mission_blocked' });
        const german = eventTexts('de').mission_blocked;
        expect(event.title).toBe(german.title);
        expect(event.description).toBe(german.description);
        expect(event.key).toBe('mission_blocked');
    });

    it.each<[string, Partial<NotificationMatrixEventDto>]>([
        ['an event this page does not know', { key: 'something_new' }],
        ['an event of a plugin', { source: 'plugin', pluginId: 'demo' }],
    ])('keeps the words of the API for %s', (_name, over) => {
        const event = readInGerman(over);
        expect(event.title).toBe('Words of the API');
        expect(event.description).toBe('A sentence of the API.');
    });
});
