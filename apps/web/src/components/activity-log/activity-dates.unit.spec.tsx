import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ActivityTimestamp } from './ActivityTimestamp';

const TWO_HOURS = 2 * 60 * 60 * 1000;

describe('how long ago something happened', () => {
    it.each([
        ['en', '2 hours ago'],
        ['de', 'vor 2 Stunden'],
        ['ar', 'قبل ساعتين'],
        ['ja', '2 時間前'],
    ])('reads in the language of the page: %s', (locale, shown) => {
        const value = new Date(Date.now() - TWO_HOURS).toISOString();
        const { container } = render(
            <NextIntlClientProvider locale={locale} messages={{}}>
                <ActivityTimestamp value={value} variant="relative" />
            </NextIntlClientProvider>,
        );
        expect(container.querySelector('time')).toHaveTextContent(shown);
    });
});
