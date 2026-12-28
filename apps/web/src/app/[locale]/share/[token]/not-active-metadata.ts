import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

/** For crawlers, until the owner of the workspace allows them. */
export const NOT_FOR_SEARCH: Metadata['robots'] = {
    index: false,
    follow: false,
    noarchive: true,
    nosnippet: true,
};

export async function notActiveMetadata(): Promise<Metadata> {
    const t = await getTranslations('share.notActive');
    return { title: t('title'), referrer: 'no-referrer', robots: NOT_FOR_SEARCH };
}
