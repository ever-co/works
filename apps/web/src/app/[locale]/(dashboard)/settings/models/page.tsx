import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { modelAccountsAPI } from '@/lib/api/model-accounts';
import { modelPoliciesAPI } from '@/lib/api/model-policies';
import { ModelDefaultsPanel } from '@/components/settings/models/ModelDefaultsPanel';
import { ModelSettings } from '@/components/settings/models/ModelSettings';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.settings.models');
    return { title: t('title') };
}

interface ModelsSettingsPageProps {
    searchParams: Promise<{ add?: string | string[] }>;
}

/**
 * Settings → Models: the workspace's accounts per AI provider and its default
 * model (AW-16).
 *
 * The three reads run side by side and fail apart: each part of the page that
 * misses its own says so, and the others still show.
 *
 * `?add=<provider>` opens the dialog that adds a key for that AI provider.
 */
export default async function ModelsSettingsPage({ searchParams }: ModelsSettingsPageProps) {
    const { add } = await searchParams;
    const [list, providerList, defaults] = await Promise.allSettled([
        modelAccountsAPI.list(),
        modelAccountsAPI.providers(),
        modelPoliciesAPI.workspace(),
    ]);
    const providers = valueOrNull(providerList);

    return (
        <div className="space-y-8">
            <ModelSettings
                list={valueOrNull(list)}
                providers={providers}
                addForProvider={typeof add === 'string' ? add : undefined}
            />
            <ModelDefaultsPanel defaults={valueOrNull(defaults)} providers={providers} />
        </div>
    );
}

function valueOrNull<T>(result: PromiseSettledResult<T>): T | null {
    if (result.status === 'fulfilled') return result.value;
    return null;
}
