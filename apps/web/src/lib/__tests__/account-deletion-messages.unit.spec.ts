import { checkTranslatedStrings } from './translated-strings-check';

/**
 * The account deletion pages (request by email, confirm) and the summary of what is deleted and what is
 * kept were in English on every translated page.
 */
checkTranslatedStrings({
    name: 'account deletion strings',
    roots: ['auth.deleteAccount'],
    minimumLeaves: 62,
    sameInEveryLocale: ['auth.deleteAccount.request.form.email.placeholder'],
    numericValues: { count: 3 },
});
