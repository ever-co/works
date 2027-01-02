import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import {
    CLOCK_TIME,
    SHORT_DATE,
    ShowDateTime,
    useDateTimeText,
    useRelativeTimeText,
} from './show-datetime';

const NOON = '2026-08-01T12:00:00.000Z';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type Value = string | number | Date | null | undefined;

function inLocale(locale: string, node: ReactElement): ReactElement {
    return (
        <NextIntlClientProvider locale={locale} messages={{}}>
            {node}
        </NextIntlClientProvider>
    );
}

function DateText({ value, options }: { value: Value; options?: Intl.DateTimeFormatOptions }) {
    const dateTimeText = useDateTimeText();
    return <p data-testid="text">{dateTimeText(value, options)}</p>;
}

function RelativeText({ value, now }: { value: Value; now?: number }) {
    const relativeTimeText = useRelativeTimeText();
    return <p data-testid="text">{relativeTimeText(value, now)}</p>;
}

function textOf(locale: string, node: ReactElement): string | null {
    render(inLocale(locale, node));
    return screen.getByTestId('text').textContent;
}

describe('useDateTimeText', () => {
    it.each([
        ['en', 'Aug 1, 2026'],
        ['de', '1. Aug. 2026'],
        ['fr', '1 août 2026'],
        ['ja', '2026年8月1日'],
    ])('shows a date in the %s format', (locale, shown) => {
        expect(textOf(locale, <DateText value={NOON} options={SHORT_DATE} />)).toBe(shown);
    });

    it('shows the date with the time when no format is asked for', () => {
        const shown = textOf('de', <DateText value={NOON} />);
        expect(shown).toMatch(/^(31\.07|01\.08|02\.08)\.2026, \d{2}:\d{2}$/);
    });

    it('keeps the time zone a format asks for', () => {
        const inTokyo = { ...CLOCK_TIME, timeZone: 'Asia/Tokyo' };
        expect(textOf('de', <DateText value={NOON} options={inTokyo} />)).toBe('21:00');
    });

    it('takes a Date and a number of milliseconds too', () => {
        const date = new Date(NOON);
        expect(textOf('en', <DateText value={date} options={SHORT_DATE} />)).toBe('Aug 1, 2026');
        document.body.innerHTML = '';
        const milliseconds = date.getTime();
        expect(textOf('en', <DateText value={milliseconds} options={SHORT_DATE} />)).toBe(
            'Aug 1, 2026',
        );
    });

    it.each([[null], [undefined], [''], ['not a date']])('shows a dash for %s', (value) => {
        expect(textOf('en', <DateText value={value} />)).toBe('—');
    });
});

describe('useRelativeTimeText', () => {
    it.each([
        ['en', -2 * HOUR, '2 hours ago'],
        ['de', -2 * HOUR, 'vor 2 Stunden'],
        ['ar', -2 * HOUR, 'قبل ساعتين'],
        ['de', -DAY, 'vor 1 Tag'],
        ['de', 3 * DAY + HOUR, 'in 3 Tagen'],
        ['de', -5_000, 'vor 5 Sekunden'],
        ['en', 0, 'now'],
    ])('reads right in %s for %i ms', (locale, offset, shown) => {
        const now = Date.parse(NOON);
        expect(textOf(locale, <RelativeText value={now + offset} now={now} />)).toBe(shown);
    });

    it('counts from the present when no clock is given', () => {
        const value = new Date(Date.now() - 6 * MINUTE);
        expect(textOf('de', <RelativeText value={value} />)).toBe('vor 6 Minuten');
    });

    it.each([[null], ['not a date']])('shows a dash for %s', (value) => {
        expect(textOf('en', <RelativeText value={value} />)).toBe('—');
    });
});

describe('the server render, which does not know the visitor', () => {
    it('leaves every time out', () => {
        const page = (
            <>
                <DateText value={NOON} options={SHORT_DATE} />
                <RelativeText value={NOON} />
                <ShowDateTime value={NOON} />
            </>
        );
        const serverRender = renderToString(inLocale('en', page));
        expect(serverRender.match(/data-testid="text"/g)).toHaveLength(2);
        expect(serverRender).not.toMatch(/\d|ago/);
    });
});
