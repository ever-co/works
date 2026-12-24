import 'server-only';
import { getTranslations } from 'next-intl/server';
import { readableErrorMessage } from '@/lib/readable-error-message';

/** The text a page shows in place of the part it could not load. */
export async function loadErrorText(error: unknown): Promise<string> {
    const t = await getTranslations('api.errors');
    return readableErrorMessage(error, t('noAnswer'));
}

/** The same for one result of `Promise.allSettled`; null when that part was loaded. */
export async function settledLoadErrorText(
    result: PromiseSettledResult<unknown>,
): Promise<string | null> {
    if (result.status === 'fulfilled') return null;
    return loadErrorText(result.reason);
}
