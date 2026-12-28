import 'server-only';
import { getTimeZone } from 'next-intl/server';
import { notificationPreferencesAPI } from './api/notification-preferences';

/**
 * The zone the runs ledger counts its days in: the one chosen in Settings, read from the account
 * because it goes to the API with the request, else the zone of the page. So "today" is the same
 * day here and on Home.
 */
export async function loadLedgerTimeZone(): Promise<string> {
    const pageTimeZone = await getTimeZone();
    try {
        const { preference } = await notificationPreferencesAPI.getPreferences();
        return preference?.timezone || pageTimeZone;
    } catch {
        return pageTimeZone;
    }
}
