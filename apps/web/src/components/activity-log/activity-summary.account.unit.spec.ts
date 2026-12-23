import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import type { ActivityLogEntry } from '@/lib/api/activity-log';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { formatActivitySummary } from './activity-summary';

type SummaryInput = Pick<
    ActivityLogEntry,
    'actionType' | 'action' | 'status' | 'summary' | 'details'
>;

function summaryIn(locale: string, row: SummaryInput): string {
    const t = createTranslator({
        locale,
        messages: localeMessages(locale),
        namespace: 'dashboard.activity.summary',
    });
    return formatActivitySummary(row, t);
}

function accountRow(actionType: string, action: string, summary: string): SummaryInput {
    return { actionType, action, status: 'completed', summary };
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
            'Anonymous user saved the account with GitHub',
        );
        const inherited = accountRow('user_login', 'constructor', 'Signed in');

        expect(summaryIn('de', unknownProvider)).toBe('Signed in via Okta');
        expect(summaryIn('de', claimed)).toBe('Anonymous user saved the account with GitHub');
        expect(summaryIn('de', inherited)).toBe('Signed in');
        expect(summaryIn('de', accountRow('user_login', 'user.login.toString', 'Signed in'))).toBe(
            'Signed in',
        );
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
