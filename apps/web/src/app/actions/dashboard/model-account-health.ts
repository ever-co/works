'use server';

import type { ModelAccountView } from '@ever-works/contracts';
import { getAuthFromCookie } from '@/lib/auth';
import { modelAccountsAPI } from '@/lib/api/model-accounts';

/**
 * The provider accounts for the banner under the header. Null for somebody who
 * may not change them, and when they could not be read: nobody is told about a
 * problem they cannot solve, or about one that is only guessed.
 */
export async function readModelAccountsForBannerAction(): Promise<ModelAccountView[] | null> {
    const user = await getAuthFromCookie();
    if (!user) return null;

    try {
        const { accounts, canManage } = await modelAccountsAPI.list();
        if (!canManage) return null;
        return accounts;
    } catch {
        return null;
    }
}
