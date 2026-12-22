import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames } from './locale-messages';

const HINT = 'dashboard.workDetail.items.editContentDescription';

describe('the explanation in the item content editor', () => {
    it.each(localeNames())('names the <slug>.md file in %s', (locale) => {
        const errors: string[] = [];
        const translate = createTranslator({
            locale,
            messages: localeMessages(locale),
            onError: (error) => errors.push(error.message),
        }) as unknown as (key: string) => string;

        expect(translate(HINT)).toContain('<slug>.md');
        expect(errors).toEqual([]);
    });
});
