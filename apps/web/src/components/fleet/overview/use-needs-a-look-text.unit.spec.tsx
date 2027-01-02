import type { ReactNode } from 'react';
import type { NeedsALookFacts, NeedsALookItem, NeedsALookMessageCode } from '@ever-works/contracts';
import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { LOCALES } from '@/lib/constants';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { useNeedsALookText } from './use-needs-a-look-text';

const GIB = 1024 ** 3;
const name = 'studio-pc';
const provider = 'DigitalOcean';
const price = { hourlyCents: 2.4, currency: 'usd' };
const RESETS_AT = '2027-01-05T14:30:00.000Z';

const FACTS: { [Code in NeedsALookMessageCode]: NeedsALookFacts<Code>[] } = {
    'disk-critical': [
        { freeBytes: 2 * GIB, floorBytes: 5 * GIB, percent: 97 },
        { freeBytes: 2 * GIB, floorBytes: 5 * GIB },
    ],
    'disk-low': [{ freeBytes: 12 * GIB, percent: 94 }, { freeBytes: 12 * GIB }],
    'model-limit': [{ provider: 'codex', until: RESETS_AT }],
    'model-limits': [{ provider: 'codex', until: RESETS_AT }],
    'cpu-above-ceiling': [{ value: 96, limit: 90 }],
    'memory-above-ceiling': [{ valueMb: 15000, limitMb: 14000 }],
    'disk-below-floor': [{ freeBytes: 2 * GIB, floorBytes: 5 * GIB }],
    'work-paused': [{ reason: 'maintenance' }, {}],
    quarantined: [
        { name, reason: 'three jobs hung', command: 'ever-works-node resume' },
        { name, command: 'ever-works-node resume' },
    ],
    'upgrade-required': [
        { name, version: '1.2.0', minVersion: '1.4.0', command: 'ever-works-node upgrade' },
        { name, command: 'ever-works-node upgrade' },
    ],
    'reports-health-only': [{ name, command: 'ever-works-node start --work' }],
    'helper-changed': [{ name, command: 'ever-works-node screen approve' }],
    'helper-reduced-trust': [{ name }],
    'runs-failed': [
        { name, count: 1, more: false },
        { name, count: 3, more: false, cause: 'disk-full' },
        { name, count: 20, more: true, cause: 'network' },
        { name, count: 21, more: true, cause: 'auth-refused' },
        { name, count: 5, more: false, cause: 'ref-not-found' },
        { name, count: 2, more: false, cause: 'timeout' },
        { name, count: 2, more: false, cause: 'repository-cache-corrupt' },
        { name, count: 2, more: false, cause: 'permission-denied' },
        { name, count: 2, more: false, cause: 'a cause of a later version' },
    ],
    'agent-not-ready': [
        { name, next: 'install' },
        { name, next: 'sign-in', sessionExpired: ['Claude Code'], signedOut: ['Codex'] },
        { name, next: 'open', tooOld: ['Codex'], notInstalled: ['Claude Code', 'Gemini CLI'] },
        { name, next: 'open', accessDenied: ['Codex'], limitReached: ['Claude Code'] },
        { name, next: 'a step of a later version', unsupported: ['Gemini CLI'] },
    ],
    'session-waiting': [
        { name, agent: 'Atlas', provider: 'Claude Code', prompt: 'Run the migration?' },
        { name, provider: 'Claude Code' },
        { name },
    ],
    'sessions-ended': [
        { name, count: 1 },
        { name, count: 2 },
    ],
    'schedule-missed': [
        { name, schedule: 'Nightly tests', paused: false, pauseAfter: 5 },
        { name, paused: true, pauseAfter: 5 },
    ],
    'schedule-failed': [
        { name, schedule: 'Nightly tests', count: 1, paused: false, pauseAfter: 5 },
        { name, schedule: 'Nightly tests', count: 5, paused: true, pauseAfter: 5 },
        { name, count: 2, paused: false, pauseAfter: 3 },
    ],
    'machine-unclaimed': [
        { name, provider, ...price },
        { name, provider, currency: 'usd' },
    ],
    'machine-gone': [{ name, provider }],
    'machine-refused': [{ name, provider }],
    'machine-failed': [{ name }],
    'machine-powered-off': [
        { name, hours: 2, billsWhileOff: true, provider, ...price },
        { name, hours: 2, billsWhileOff: false },
    ],
    'machine-idle': [
        { name, hours: 3, idleCents: 21, ...price },
        { name, hours: 3, ...price },
    ],
    'machine-not-enrolled': [{ name, provider, minutes: 90, ...price }],
    'job-without-runner': [
        {
            repository: 'acme/garden',
            job: 'deploy',
            run: 42,
            reason: 'missing-label',
            subject: 'gpu',
        },
        { repository: 'acme/garden', job: 'deploy', reason: 'runner-offline', subject: 'runner-7' },
        { repository: 'acme/garden', job: 'deploy', reason: 'not-taken' },
    ],
    'runner-stopped': [{ runner: 'runner-7', target: 'acme/garden', minutes: 45 }],
};

/** These say the state only; the rest of the row is a name or the words of a provider. */
const WITHOUT_OWN_DETAIL: NeedsALookMessageCode[] = [
    'model-limit',
    'model-limits',
    'cpu-above-ceiling',
    'memory-above-ceiling',
    'disk-below-floor',
    'work-paused',
    'session-waiting',
    'machine-failed',
];

function itemWith(message: unknown): NeedsALookItem {
    return {
        id: 'item-1',
        nodeId: 'node-1',
        severity: 'warn',
        kind: 'disk-low',
        title: 'The title of the API',
        detail: 'The detail of the API',
        message: message as NeedsALookItem['message'],
        action: { label: 'Open', route: '/fleet/computers/node-1' },
        since: RESETS_AT,
    };
}

function writerFor(locale: string) {
    const wrapper = ({ children }: { children: ReactNode }) => (
        <NextIntlClientProvider
            locale={locale}
            messages={localeMessages(locale)}
            timeZone="UTC"
            onError={(error) => {
                throw error;
            }}
        >
            {children}
        </NextIntlClientProvider>
    );
    const { result } = renderHook(() => useNeedsALookText(), { wrapper });
    return (code: string, facts: object) => {
        const { title, detail } = result.current(itemWith({ code, facts }));
        return { title, detail };
    };
}

const MESSAGES = Object.entries(FACTS).flatMap(([code, list]) =>
    list.map((facts: object) => ({ code: code as NeedsALookMessageCode, facts })),
);

/** The words between the values, so that a text left in English is found. */
function wordsOf(text: string, facts: object): string {
    let words = text;
    for (const value of Object.values(facts).flat()) words = words.replaceAll(String(value), '');
    return words;
}

describe('useNeedsALookText', () => {
    it.each(LOCALES)('writes every sentence in %s', (locale) => {
        const write = writerFor(locale);
        const writeEnglish = writerFor('en');
        for (const { code, facts } of MESSAGES) {
            const { title, detail } = write(code, facts);
            const place = `${locale} ${code} ${JSON.stringify(facts)}`;
            expect(title, place).not.toMatch(/The title of the API|[{}]|undefined|NaN/);
            expect(detail, place).not.toMatch(/[{}]|undefined|NaN/);
            const isDetailOfApi = detail === 'The detail of the API';
            expect(isDetailOfApi, place).toBe(WITHOUT_OWN_DETAIL.includes(code));
            if (locale === 'en') continue;
            const english = writeEnglish(code, facts);
            expect(wordsOf(title, facts), place).not.toBe(wordsOf(english.title, facts));
            if (!isDetailOfApi) expect(detail, place).not.toBe(english.detail);
        }
    });

    it('writes German with the numbers of the language', () => {
        const write = writerFor('de');
        expect(write('disk-low', { freeBytes: 2.5 * GIB, percent: 94 }).title).toMatch(
            /^Festplatte zu 94\s% voll · 2,5\sGiB frei$/,
        );
        expect(write('runs-failed', { name, count: 3, more: true, cause: 'disk-full' })).toEqual({
            title: 'Mindestens die letzten 3 Agent-Ausführungen sind fehlgeschlagen',
            detail: 'Die letzte konnte nicht starten: Die Festplatte des Computers ist voll. Die vollständige Meldung steht im Job-Verlauf des Computers.',
        });
        expect(
            write('agent-not-ready', {
                name,
                next: 'sign-in',
                notInstalled: ['Gemini CLI'],
                signedOut: ['Claude Code', 'Codex'],
            }).title,
        ).toBe(
            'Kann keine Agenten ausführen: Gemini CLI ist nicht installiert; Claude Code und Codex sind abgemeldet',
        );
    });

    it('uses the plural forms of Polish', () => {
        const write = writerFor('pl');
        const titles = [1, 3, 5].map((count) => write('sessions-ended', { name, count }).title);
        expect(titles).toEqual([
            'Uruchomiono ponownie, 1 sesja zakończyła się bez wyniku',
            'Uruchomiono ponownie, 3 sesje zakończyły się bez wyniku',
            'Uruchomiono ponownie, 5 sesji zakończyło się bez wyniku',
        ]);
    });

    it('keeps a command in one piece in Arabic', () => {
        const command = 'ever-works-node resume --force';
        const { detail } = writerFor('ar')('quarantined', { name, command });
        expect(detail).toContain(`\u200e${command}\u200e`);
    });

    it.each(['ar', 'he'])('keeps a number apart from the name before it in %s', (locale) => {
        const facts = { name, schedule: 'Nightly tests', count: 5, paused: false, pauseAfter: 5 };
        const { title } = writerFor(locale)('schedule-failed', facts);
        expect(title).toContain('\u2068Nightly tests\u2069');
    });

    it.each([
        ['a code of a later version', { code: 'coffee-low', facts: { cups: 1 } }],
        ['a missing fact', { code: 'disk-critical', facts: { percent: 97 } }],
        [
            'a bill without its price',
            { code: 'machine-powered-off', facts: { name, hours: 2, billsWhileOff: true } },
        ],
        ['no code', undefined],
    ])('keeps the sentence of the API for %s', (_case, message) => {
        const wrapper = ({ children }: { children: ReactNode }) => (
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                {children}
            </NextIntlClientProvider>
        );
        const { result } = renderHook(() => useNeedsALookText(), { wrapper });
        expect(result.current(itemWith(message))).toMatchObject({
            title: 'The title of the API',
            detail: 'The detail of the API',
        });
    });
});
