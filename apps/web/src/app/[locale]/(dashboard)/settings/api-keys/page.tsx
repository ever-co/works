import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { apiKeysAPI } from '@/lib/api/api-keys';
import { teamsAPI, type TeamsOrganization } from '@/lib/api/teams';
import { ApiKeysSettings } from '@/components/settings/ApiKeysSettings';
import {
    IntegrationKeysSection,
    type IntegrationKeyOrganizationOption,
} from '@/components/settings/IntegrationKeysSection';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('metadata.pages');
    return { title: t('apiKeys') };
}

function firstParam(value: string | string[] | undefined): string | null {
    const raw = Array.isArray(value) ? value[0] : value;
    return typeof raw === 'string' && raw.length > 0 ? raw : null;
}

/** No address means no card: an API that cannot tell is treated like one that has none. */
async function readMcpServerUrl(): Promise<string | null> {
    try {
        const server = await apiKeysAPI.mcpServer();
        return server?.url ?? null;
    } catch {
        return null;
    }
}

function toKeyOrganization(organization: TeamsOrganization): IntegrationKeyOrganizationOption {
    return {
        id: organization.id,
        slug: organization.slug,
        displayName: organization.displayName,
    };
}

export default async function ApiKeysSettingsPage({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const initialKeys = await apiKeysAPI.list().catch(() => null);

    // EW-P1-7 — integration keys (`ew_int_…`), listed apart from personal keys.
    // The workspace owner sees them; anyone else gets an empty list.
    const integrationKeys = await apiKeysAPI.listIntegration().catch(() => null);
    const [organizations, mcpServerUrl] = await Promise.all([
        teamsAPI.findOrganizations(),
        readMcpServerUrl(),
    ]);

    // Deep link: `?new=integration&preset=ever-gauzy` opens the dialog preset.
    const params = await searchParams;
    const openIntegrationDialog = firstParam(params.new) === 'integration';
    const preset = firstParam(params.preset);

    return (
        <div className="space-y-12">
            <ApiKeysSettings initialKeys={initialKeys} mcpServerUrl={mcpServerUrl} />
            <IntegrationKeysSection
                initialKeys={integrationKeys}
                organizations={organizations?.map(toKeyOrganization) ?? null}
                openOnArrival={openIntegrationDialog}
                initialPreset={preset}
            />
        </div>
    );
}
