import { expect, it } from 'vitest';
import { describeAreaStrings } from './area-strings';
import { readLocaleBundle } from './locale-messages';

/** The pages where a person signs in, signs up, resets a password or confirms an address. */
describeAreaStrings({
    name: 'Sign-in pages',
    root: 'auth',
    sameInEveryLocale: [
        'login.form.email.placeholder',
        'login.socialLogin.google',
        'login.socialLogin.github',
        'register.form.email.placeholder',
        'register.socialSignUp.google',
        'register.socialSignUp.github',
        'deleteAccount.request.form.email.placeholder',
    ],
    sameAsEnglishIn: {
        'login.form.password.label': ['it'],
        'login.tabs.password': ['it'],
        'register.form.password.label': ['it'],
    },
    leafCount: 269,
    numericValues: { count: 3 },
    requirePluralForms: true,
});

describeAreaStrings({
    name: 'Address confirmation notice',
    root: 'dashboard.toasts.emailVerification',
    leafCount: 4,
});

describeAreaStrings({
    name: 'Sign-in errors from the server',
    root: 'api.errors',
    leafCount: 15,
});

describeAreaStrings({
    name: 'Sign-in form errors',
    root: 'validation.auth',
    leafCount: 15,
});

it('has no Chinese characters in the Hindi sign-in pages', () => {
    expect(JSON.stringify(readLocaleBundle('hi').auth)).not.toMatch(/\p{Script=Han}/u);
});
