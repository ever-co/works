import { describe, expect, it } from 'vitest';
import { localeNames, rawText } from './locale-messages';

/**
 * The Job runtime settings page offers three modes by their full names ("Inherit (platform
 * default)", "Bring your own credentials", "Override provider and credentials"). Its help texts
 * used to call two of them "BYO / Override", an abbreviation the page never shows, and joined them
 * with a spaced slash, which Arabic and Hebrew do not use.
 */
const HELP_TEXTS = [
    'subtitle',
    'trigger.banner.override',
    'trigger.fields.accessTokenHelper',
    'trigger.fields.secretKeyHelper',
    'trigger.fields.projectRefHelper',
    'bullmq.fields.redisUrlHelper',
    'pgboss.fields.connectionStringHelper',
];

const ROOT = 'dashboard.settings.jobRuntime';

describe('Job runtime help texts name the modes as the mode choice does', () => {
    const cases = localeNames().flatMap((locale) => HELP_TEXTS.map((key) => [locale, key]));

    it.each(cases)('%s %s does not say BYO', (locale, key) => {
        expect(rawText(locale, `${ROOT}.${key}`)).not.toContain('BYO');
    });

    it.each(cases)('%s %s joins no two words with a spaced slash', (locale, key) => {
        expect(rawText(locale, `${ROOT}.${key}`)).not.toContain(' / ');
    });
});
