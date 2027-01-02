import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import type { ActivityLogEntry } from '@/lib/api/activity-log';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { formatActivitySummary } from './activity-summary';

type SummaryInput = Pick<
    ActivityLogEntry,
    'actionType' | 'action' | 'status' | 'summary' | 'details' | 'metadata'
>;

function summaryIn(locale: string, row: SummaryInput): string {
    const t = createTranslator({
        locale,
        messages: localeMessages(locale),
        namespace: 'dashboard.activity.summary',
    });
    return formatActivitySummary(row, t);
}

function accountRow(
    actionType: string,
    action: string,
    summary: string,
    metadata?: Record<string, unknown>,
): SummaryInput {
    return { actionType, action, status: 'completed', summary, metadata };
}

describe('Activity summary of account rows', () => {
    it.each([
        ['user_login', 'user.login', 'Signed in', 'Angemeldet'],
        ['user_login', 'user.login.github', 'Signed in via GitHub', 'Mit GitHub angemeldet'],
        ['user_login', 'user.login.ever-id', 'Signed in with Ever ID', 'Mit Ever ID angemeldet'],
        [
            'user_login',
            'user.login.ever-id.device',
            'Signed in from a terminal with Ever ID',
            'Über ein Terminal mit Ever ID angemeldet',
        ],
        ['user_signup', 'user.signup', 'Account created', 'Konto erstellt'],
        [
            'user_signup',
            'user.signup.ever-id',
            'Created an account with Ever ID',
            'Konto mit Ever ID erstellt',
        ],
        ['password_changed', 'user.password_changed', 'Password changed', 'Passwort geändert'],
        [
            'user_login',
            'user.logout_all',
            'Signed out from all devices',
            'Auf allen Geräten abgemeldet',
        ],
        [
            'user_login',
            'user.logout_others',
            'Signed out from all other devices',
            'Auf allen anderen Geräten abgemeldet',
        ],
        ['user_login', 'user.logout_device', 'Signed out one device', 'Ein Gerät abgemeldet'],
        ['ever_id_linked', 'auth.ever_id.linked', 'Connected Ever ID', 'Ever ID verbunden'],
        [
            'ever_id_unlinked',
            'auth.ever_id.unlinked',
            'Disconnected Ever ID',
            'Verbindung zu Ever ID getrennt',
        ],
        [
            'ever_id_logout',
            'auth.ever_id.backchannel_logout',
            'Signed out of Ever ID elsewhere',
            'An anderer Stelle von Ever ID abgemeldet',
        ],
    ])(
        'says what a %s row with action %s records in the page language',
        (actionType, action, stored, german) => {
            expect(summaryIn('de', accountRow(actionType, action, stored))).toBe(german);
        },
    );

    it('names the provider as it is written in English too', () => {
        const row = accountRow('user_login', 'user.login.google', 'Signed in via Google');

        expect(summaryIn('en', row)).toBe('Signed in with Google');
    });

    it('keeps the stored summary of an account row whose words it does not know', () => {
        const unknownProvider = accountRow('user_login', 'user.login.okta', 'Signed in via Okta');
        const claimed = accountRow(
            'user_login',
            'user.account_claimed',
            'Anonymous user saved the account with Okta',
            { provider: 'okta' },
        );
        const inherited = accountRow('user_login', 'constructor', 'Signed in');

        expect(summaryIn('de', unknownProvider)).toBe('Signed in via Okta');
        expect(summaryIn('de', claimed)).toBe('Anonymous user saved the account with Okta');
        expect(summaryIn('de', inherited)).toBe('Signed in');
        expect(summaryIn('de', accountRow('user_login', 'user.login.toString', 'Signed in'))).toBe(
            'Signed in',
        );
    });

    it.each([
        [
            'a temporary account',
            accountRow(
                'user_login',
                'user.anonymous_created',
                'Anonymous user created (zero-friction flow)',
            ),
            'Temporäres Konto erstellt',
        ],
        [
            'a temporary account saved with an email',
            accountRow('user_login', 'user.account_claimed', 'Anonymous user claimed account'),
            'Konto gespeichert',
        ],
        [
            'a temporary account saved with a provider',
            accountRow(
                'user_login',
                'user.account_claimed',
                'Anonymous user saved the account with Google',
                { provider: 'google' },
            ),
            'Konto mit Google gespeichert',
        ],
        [
            'an account confirmed by email',
            accountRow('user_login', 'user.confirmed', 'Signed in via local'),
            'Mit E-Mail angemeldet',
        ],
        [
            'an account confirmed with no provider',
            accountRow('user_login', 'user.confirmed', 'Signed in via email'),
            'Mit E-Mail angemeldet',
        ],
        [
            'an account confirmed with a provider',
            accountRow('user_login', 'user.confirmed', 'Signed in via github'),
            'Mit GitHub angemeldet',
        ],
        [
            'a refused Ever ID sign-in',
            accountRow(
                'user_login',
                'auth.ever_id.sign_in_refused',
                'Sign-in with Ever ID refused',
            ),
            'Anmeldung mit Ever ID abgelehnt',
        ],
        [
            'an app reading the App Works',
            accountRow(
                'delegated_access',
                'auth.ever_id.delegated_read',
                'Garden Planner read your App Works',
                { identityId: 'i1', clientId: 'c1', clientName: 'Garden Planner' },
            ),
            'Garden Planner hat Ihre App Works gelesen',
        ],
        [
            'a changed Ever ID setting',
            accountRow(
                'identity_provider_config_changed',
                'auth.ever_id.config_changed',
                'Ever ID configuration changed',
                { fields: ['clientId'] },
            ),
            'Einstellungen von Ever ID geändert',
        ],
    ])('says what %s records in the page language', (_kind, row, german) => {
        expect(summaryIn('de', row)).toBe(german);
    });

    it('keeps the stored summary when the row lacks the name its sentence needs', () => {
        const otherAccount = accountRow('user_login', 'user.confirmed', 'Signed in via anonymous');
        const unnamedApp = accountRow(
            'delegated_access',
            'auth.ever_id.delegated_read',
            ' read your App Works',
            { clientName: ' ' },
        );
        const oddProvider = accountRow(
            'user_login',
            'user.account_claimed',
            'Anonymous user saved the account with GitHub',
            { provider: 42 },
        );

        expect(summaryIn('de', otherAccount)).toBe('Signed in via anonymous');
        expect(summaryIn('de', unnamedApp)).toBe(' read your App Works');
        expect(summaryIn('de', oddProvider)).toBe('Anonymous user saved the account with GitHub');
    });

    it('still counts the items of a finished generation', () => {
        const generation: SummaryInput = {
            actionType: 'generation',
            action: 'generation.completed',
            status: 'completed',
            summary: 'Generation completed',
            details: { newItemsCount: 2, updatedItemsCount: 1, totalItemsCount: 40 },
        };

        expect(summaryIn('en', generation)).toBe('Added 2. Changed 1. Total: 40');
    });
});
