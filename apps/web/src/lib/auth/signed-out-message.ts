import { getTranslations } from 'next-intl/server';

/** What an action answers when the session is over, in the language of the page. */
export async function signedOutMessage(): Promise<string> {
    const t = await getTranslations('api.errors');
    return t('unauthorizedLogin');
}
