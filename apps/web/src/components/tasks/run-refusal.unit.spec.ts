import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames } from '@/lib/__tests__/locale-messages';
import { saysNothingStarted } from './run-refusal';

describe.each(localeNames())('the reasons of a run that did not start in %s', (locale) => {
    const { refusedFallback, refusals } = localeMessages(locale).dashboard.tasksPage.runMenu;
    const nothingStarted = refusedFallback.replace(/[.。।]$/, '');
    const keys = Object.keys(refusals) as (keyof typeof refusals)[];

    it('says so itself where a sentence around it relies on that', () => {
        const startingWithIt = keys.filter((key) => refusals[key].startsWith(nothingStarted));
        expect(startingWithIt).toEqual(['jobRuntimeNotConfigured', 'agentNotFound']);
        expect(startingWithIt.every(saysNothingStarted)).toBe(true);
    });
});
