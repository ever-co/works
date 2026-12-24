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
    leafCount: 17,
});

describeAreaStrings({
    name: 'Sign-in form errors',
    root: 'validation.auth',
    leafCount: 15,
});

it('has no Chinese characters in the Hindi sign-in pages', () => {
    expect(JSON.stringify(readLocaleBundle('hi').auth)).not.toMatch(/\p{Script=Han}/u);
});

/** The second word some of these texts used, so the message named another email than its page. */
const OTHER_NAME: Record<string, RegExp> = {
    bg: /проверк/i,
    de: /Bestätigung/,
    ko: /인증|검증/,
    ru: /верифи/i,
    uk: /перевірк|перевірен|перевірити/i,
};

const VERIFICATION_EMAIL_TEXTS = [
    'auth.error.actions.resendVerification',
    'auth.error.verifyEmail',
    'auth.resendVerification',
    'dashboard.settings.profile.emailVerification',
    'dashboard.toasts.emailVerification',
    'metadata.pages.resendVerification',
    'api.errors.resendVerificationFailed',
    'actions.settings.emailVerification.sent',
    'actions.settings.emailVerification.sendFailed',
];

function valueAt(locale: string, key: string): unknown {
    return key
        .split('.')
        .reduce<unknown>(
            (value, part) => (value as Record<string, unknown>)[part],
            readLocaleBundle(locale),
        );
}

it.each(Object.keys(OTHER_NAME))('uses one name for the verification email in %s', (locale) => {
    const texts = VERIFICATION_EMAIL_TEXTS.map((key) => JSON.stringify(valueAt(locale, key)));

    expect(texts.filter((text) => OTHER_NAME[locale].test(text))).toEqual([]);
});
