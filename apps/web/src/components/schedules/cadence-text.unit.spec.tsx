import type { ReactNode } from 'react';
import { render, renderHook, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages, localeNames } from '@/lib/__tests__/locale-messages';
import type { ScheduleEntry } from '@/lib/api/schedules';

const { getSchedules } = vi.hoisted(() => ({ getSchedules: vi.fn() }));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/dashboard/schedules', () => ({ getSchedules }));
vi.mock('./ScheduleRowMenu', () => ({ ScheduleRowMenu: () => null }));

import { SchedulesList } from './SchedulesList';
import { ScheduleWorkspaceRow } from './ScheduleWorkspaceRow';
import { useCadenceText } from './use-cadence-text';

function schedule(cadenceRaw: string | null, over: Partial<ScheduleEntry> = {}): ScheduleEntry {
    return {
        id: 'agent_heartbeat:1',
        sourceType: 'agent_heartbeat',
        ownerType: 'agent',
        ownerId: '1',
        ownerName: 'Nova',
        ownerLink: '/agents/1',
        cadenceRaw,
        cadenceHuman: 'Text of the API',
        nextRunAt: null,
        lastRunAt: null,
        lastRunStatus: null,
        status: 'active',
        enabled: true,
        ...over,
    };
}

const EVENT = schedule(null, { sourceType: 'inbound_trigger' });

function pageIn(locale: string) {
    return function Page({ children }: { children: ReactNode }) {
        return (
            <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
                {children}
            </NextIntlClientProvider>
        );
    };
}

function cadenceIn(locale: string, entry: ScheduleEntry): string {
    const { result } = renderHook(() => useCadenceText(), { wrapper: pageIn(locale) });
    return result.current(entry);
}

describe('useCadenceText', () => {
    it.each([
        ['*/5 * * * *', 'Every 5 minutes'],
        ['0 * * * *', 'Every hour'],
        ['17 * * * *', 'Every hour at minute 17'],
        ['17 */2 * * *', 'Every 2 hours at minute 17'],
        ['weekly', 'Every week'],
        ['0 9 * * *', 'Every day at 09:00'],
        ['0 9 * * 1', 'Every Monday at 09:00'],
        ['0 9 * * 1-5', 'Every weekday at 09:00'],
        ['0 9 * * 1,3', 'Monday and Wednesday at 09:00'],
        ['0 9 * * 0,1,2,3,4,5,6', 'Every day at 09:00'],
        ['0 9 1 * *', 'Monthly on day 1 at 09:00'],
        ['FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', 'Every 2 weeks on Monday'],
        ['manual', 'Manual'],
    ])('says %s in English as "%s"', (raw, expected) => {
        expect(cadenceIn('en', schedule(raw))).toBe(expected);
    });

    it.each([
        ['de', '*/5 * * * *', 'Alle 5 Minuten'],
        ['de', '0 9 * * 1', 'Jeden Montag um 09:00'],
        ['de', '17 */2 * * *', 'Alle 2 Stunden, jeweils in Minute 17'],
        ['de', '0 9 1 * *', 'Monatlich am 1. um 09:00'],
        ['fr', '0 9 * * 1,3', 'Lundi et mercredi à 09:00'],
        ['fr', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', 'Toutes les 2 semaines\u00a0: lundi'],
        ['ru', '*/2 * * * *', 'Каждые 2 минуты'],
        ['ru', '*/5 * * * *', 'Каждые 5 минут'],
        ['ru', '0 9 * * 3', 'Каждую среду в 09:00'],
        ['pl', '0 */12 * * *', 'Co 12 godzin'],
        ['ar', '0 */2 * * *', 'كل ساعتين'],
        ['he', '0 9 * * *', 'כל יום ב-09:00'],
        ['tr', '0 9 1 * *', 'Her ayın 1. günü saat 09:00'],
        ['ja', '0 9 * * 1', '毎週月曜日 09:00'],
    ])('says it in %s for %s', (locale, raw, expected) => {
        expect(cadenceIn(locale, schedule(raw))).toBe(expected);
    });

    it('names a trigger that waits for an event', () => {
        expect(cadenceIn('en', EVENT)).toBe('On event');
        expect(cadenceIn('de', EVENT)).toBe('Bei Ereignis');
    });

    it('keeps the text of the API for a schedule it has no words for', () => {
        expect(cadenceIn('de', schedule('FREQ=YEARLY'))).toBe('Text of the API');
        expect(cadenceIn('de', schedule('0 9 1 1 *', { cadenceHuman: '' }))).toBe('0 9 1 1 *');
        expect(cadenceIn('de', schedule(null, { cadenceHuman: '' }))).toBe('—');
    });

    it.each(localeNames())('has every sentence in %s', (locale) => {
        const steps = ['*/5 * * * *', '0 */3 * * *', '17 */3 * * *'];
        const days = ['0 9 * * *', '0 9 * * 1-5', '0 9 * * 2'];
        const rules = ['FREQ=DAILY;INTERVAL=3', 'FREQ=MONTHLY;INTERVAL=3', '0 9 1 * *', 'manual'];
        const entries = [...steps, ...days, ...rules].map((raw) => schedule(raw));
        const texts = [...entries, EVENT].map((entry) => cadenceIn(locale, entry));

        expect(new Set(texts).size).toBe(texts.length);
        expect(texts.join(' ')).not.toMatch(/[{}#]|cadence\.|Text of the API/);
    });
});

describe('the interval on a German Schedules page', () => {
    it('is in German on a row of the workspace', () => {
        const entry = schedule('*/5 * * * *', { cadenceHuman: 'Every 5 minutes' });
        render(<ScheduleWorkspaceRow schedule={entry} serverOffsetMs={0} />, {
            wrapper: pageIn('de'),
        });
        expect(screen.getByText('Alle 5 Minuten')).toBeInTheDocument();
        expect(screen.queryByText('Every 5 minutes')).toBeNull();
    });

    it('is in German on a row of the list', async () => {
        const entry = schedule('0 9 * * *', { cadenceHuman: 'Every day at 09:00' });
        getSchedules.mockResolvedValue({ success: true, schedules: [entry] });
        render(<SchedulesList />, { wrapper: pageIn('de') });
        expect(await screen.findByText('Täglich um 09:00')).toBeInTheDocument();
    });
});

describe('the name of a schedule', () => {
    const entry = schedule('0 9 * * *', { ownerName: 'Greenhouse sensors' });

    it('is cut at its end, not at its start, in the workspace on an Arabic page', () => {
        render(<ScheduleWorkspaceRow schedule={entry} serverOffsetMs={0} />, {
            wrapper: pageIn('ar'),
        });
        expect(screen.getByText('Greenhouse sensors')).toHaveAttribute('dir', 'auto');
    });

    it('is cut at its end, not at its start, in the list on an Arabic page', async () => {
        getSchedules.mockResolvedValue({ success: true, schedules: [entry] });
        render(<SchedulesList />, { wrapper: pageIn('ar') });
        expect(await screen.findByText('Greenhouse sensors')).toHaveAttribute('dir', 'auto');
    });
});
