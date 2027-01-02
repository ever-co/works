import { describeAreaStrings } from './area-strings';

/**
 * The account deletion pages (request by email, confirm) and the summary of what is deleted and what is
 * kept were in English on every translated page.
 */
describeAreaStrings({
    name: 'Account deletion',
    root: 'auth.deleteAccount',
    sameInEveryLocale: ['request.form.email.placeholder'],
    numericValues: { count: 3 },
});
