import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { SharingSettings } from '@/components/settings/SharingSettings';
import { sharedViewAPI } from '@/lib/api/shared-view';
import type { TeamsOrganization } from '@/lib/api/teams';
import { WEB_URL } from '@/lib/constants';
import { currentWorkspace } from '@/lib/current-workspace';
import { configuredPublicOrigin } from '@/lib/public-origin';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.sharing');
    return { title: t('title') };
}

/** The page says itself what could not be read and offers to try again. */
async function readOrNull<T>(request: Promise<T>): Promise<T | null> {
    try {
        return await request;
    } catch (error) {
        unstable_rethrow(error);
        return null;
    }
}

/** The Organization in the address, else the first one, as the other Organization pages do. */
async function openOrganization(
    organizations: TeamsOrganization[],
): Promise<TeamsOrganization | null> {
    const workspace = await currentWorkspace();
    const [first = null] = organizations;
    if (workspace.kind !== 'organization') return first;
    return organizations.find(({ slug }) => slug === workspace.slug) ?? first;
}

export default async function SharingSettingsPage() {
    const organizations = await readOrNull(sharedViewAPI.organizations());
    const organization = await openOrganization(organizations ?? []);
    const settings = organization && (await readOrNull(sharedViewAPI.get(organization.id)));

    return (
        <SharingSettings
            organizations={organizations}
            organizationId={organization?.id ?? null}
            settings={settings}
            publicOrigin={configuredPublicOrigin() ?? WEB_URL}
        />
    );
}
