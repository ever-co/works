import { describe, expect, it } from 'vitest';
import { moneyDraftText } from '@/lib/utils/typed-money';
import { localeNames, rawText } from './locale-messages';

/** The field above the message shows the same amount, so both write it the same way. */
describe('the example amount of a refused limit', () => {
    it.each(localeNames())('is written the way the field writes it in %s', (locale) => {
        const example = moneyDraftText(5000, locale);

        expect(
            rawText(locale, 'dashboard.workDetail.settings.budgets.globalCap.errorPositive'),
        ).toContain(example);
        expect(rawText(locale, 'dashboard.agentsPage.budgets.capInvalid')).toContain(example);
    });
});
