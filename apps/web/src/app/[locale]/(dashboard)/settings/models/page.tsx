import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { modelAccountsAPI } from '@/lib/api/model-accounts';
import { ModelSettings } from '@/components/settings/models/ModelSettings';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.settings.models');
    return { title: t('title') };
}

/**
 * Settings → Models: the workspace's accounts per AI provider (AW-16).
 *
 * The two lists are read side by side and fail apart: without the providers
 * the accounts still show, and without the accounts the page says so.
 */
export default async function ModelsSettingsPage() {
    const [list, providers] = await Promise.allSettled([
        modelAccountsAPI.list(),
        modelAccountsAPI.providers(),
    ]);

    return <ModelSettings list={valueOrNull(list)} providers={valueOrNull(providers)} />;
}

function valueOrNull<T>(result: PromiseSettledResult<T>): T | null {
    if (result.status === 'fulfilled') return result.value;
    return null;
}
