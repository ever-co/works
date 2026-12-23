import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { COSTS_WINDOW_DAYS } from '../api/costs.shared';
import { describeAreaStrings } from './area-strings';
import { localeMessages } from './locale-messages';

type Translate = (key: string, values: Record<string, number>) => string;

/**
 * The Costs settings page (`dashboard.settings.costs`) read English in every translated locale: the
 * spend window, the tiles, the daily chart and the tables by Agent, model and run.
 */
describeAreaStrings({
    name: 'Costs settings',
    root: 'dashboard.settings.costs',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'byAgent.colAgent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'byAgent.colRuns': ['nl'],
        'topRuns.colAgent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'topRuns.colModel': ['id', 'nl', 'pl', 'tr'],
        'topRuns.colStatus': ['de', 'id', 'nl', 'pl', 'pt'],
        'topRuns.colTask': ['it', 'vi'],
        'topRuns.runHint': ['nl'],
    },
    leafCount: 40,
    /** Arabic counts the days of the window with a plural. */
    numericValues: { days: 7 },
});

/** Arabic writes the word for days in one form from 3 to 10 and in another from 11 to 99. */
const ARABIC_WINDOW_LABELS: Readonly<Record<number, string>> = {
    7: '7 أيام',
    30: '30 يومًا',
    90: '90 يومًا',
};

describe('Costs window in Arabic', () => {
    it.each(COSTS_WINDOW_DAYS)('counts %i days', (days) => {
        const translator = createTranslator({ locale: 'ar', messages: localeMessages('ar') });
        const translate = translator as unknown as Translate;

        const label = translate('dashboard.settings.costs.window.days', { days });

        expect(label).toBe(ARABIC_WINDOW_LABELS[days]);
    });
});
