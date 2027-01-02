import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames } from '@/lib/__tests__/locale-messages';

describe('Agent access level scope words', () => {
    it.each(localeNames())('calls the workspace what the Agent card calls it (%s)', (locale) => {
        const { card, capabilities } = localeMessages(locale).dashboard.agentsPage;
        const inSentence = capabilities.accessLevels.scopes.tenant.toLocaleLowerCase(locale);
        const onCard = card.scopeTenant.toLocaleLowerCase(locale);

        expect(inSentence).toBe(onCard);
    });
});
