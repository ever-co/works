'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { ScheduleEntry } from '@/lib/api/schedules';
import { isMondayToFriday, parseCadence, type Cadence } from './schedule-cadence';

type ScheduleCadence = Pick<ScheduleEntry, 'cadenceRaw' | 'cadenceHuman' | 'sourceType'>;
type WeekdaysCadence = Extract<Cadence, { kind: 'weekdays' }>;

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** 1 January 2023 was a Sunday. */
const FIRST_SUNDAY = Date.UTC(2023, 0, 1);
const DAY_MS = 24 * 60 * 60 * 1000;

function weekdayList(days: number[], locale: string): string {
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
    const names = days.map((day) => weekday.format(FIRST_SUNDAY + day * DAY_MS));
    return new Intl.ListFormat(locale, { type: 'conjunction' }).format(names);
}

function capitalized(text: string, locale: string): string {
    const first = text.charAt(0).toLocaleUpperCase(locale);
    return first + text.slice(1);
}

function read(schedule: ScheduleCadence): Cadence | null {
    if (schedule.cadenceRaw) {
        return parseCadence(schedule.cadenceRaw);
    }
    return schedule.sourceType === 'inbound_trigger' ? { kind: 'event' } : null;
}

/** How often a schedule runs, in the page's language. The API writes `cadenceHuman` in English only. */
export function useCadenceText() {
    const t = useTranslations('dashboard.schedules.cadence');
    const locale = useLocale();

    const daysText = ({ days, weeks }: WeekdaysCadence): string => {
        if (weeks > 1) {
            const weeksText = t('weeks', { count: weeks });
            return t('weeksOn', { weeks: weeksText, days: weekdayList(days, locale) });
        }
        if (days.length === 1) {
            return t('weekday', { day: DAY_KEYS[days[0]] });
        }
        if (days.length === DAY_KEYS.length) {
            return t('days', { count: 1 });
        }
        if (isMondayToFriday(days)) {
            return t('weekdays');
        }
        return capitalized(weekdayList(days, locale), locale);
    };

    const withoutTime = (cadence: Cadence): string => {
        switch (cadence.kind) {
            case 'manual':
                return t('manual');
            case 'event':
                return t('onEvent');
            case 'every':
                return t(cadence.unit, { count: cadence.count });
            case 'weekdays':
                return daysText(cadence);
            case 'monthDay':
                return t('monthDay', { day: String(cadence.day) });
        }
    };

    return (schedule: ScheduleCadence): string => {
        const cadence = read(schedule);
        if (!cadence) {
            return schedule.cadenceHuman || schedule.cadenceRaw || '—';
        }
        const when = withoutTime(cadence);
        if ('minute' in cadence && cadence.minute !== undefined) {
            return t('whenAtMinute', { when, minute: String(cadence.minute) });
        }
        const time = 'at' in cadence ? cadence.at : null;
        return time ? t('whenAt', { when, time }) : when;
    };
}
