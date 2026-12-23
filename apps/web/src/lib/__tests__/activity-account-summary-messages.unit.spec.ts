import { describeAreaStrings } from './area-strings';

/**
 * The Activity page showed the English summary the API stores for a sign-in, a new account, a
 * saved temporary account or a changed password in every language. `account` says what each of
 * those rows records.
 */
describeAreaStrings({
    name: 'Activity account rows',
    root: 'dashboard.activity.summary',
    groups: ['account'],
    leafCount: 17,
});
