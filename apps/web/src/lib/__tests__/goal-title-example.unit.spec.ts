import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import { formatMoney, WHOLE_AMOUNT } from '@/lib/utils/money';
import { localeMessages, localeNames } from './locale-messages';

/** What the title field of a new Goal shows at 375 px, in letters. */
const ROOM_ON_A_PHONE = 30;

/** Marks for the reading direction take no room. */
const DIRECTION_MARKS = /\p{Cf}/gu;

describe('the example in the title field of a new Goal', () => {
    it.each(localeNames())('is short enough for a phone in %s', (locale) => {
        const t = createTranslator({
            locale,
            messages: localeMessages(locale),
            namespace: 'dashboard.goalNew.fields',
        });
        const amount = formatMoney(1000, 'USD', locale, WHOLE_AMOUNT);
        const example = t('titlePlaceholder', { amount });

        expect(example).toContain(amount);
        expect(example.replace(DIRECTION_MARKS, '').length).toBeLessThanOrEqual(ROOM_ON_A_PHONE);
    });
});
