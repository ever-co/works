import type { Metadata } from 'next';
import { pluginsAPI } from '@/lib/api/plugins';
import { deviceAuthAPI } from '@/lib/api/plugins-capabilities/device-auth';
import { oauthAPI, OAuthConnectionInfo } from '@/lib/api/plugins-capabilities/oauth';
import { notFoundOrThrow } from '@/lib/api/not-found-or-throw';
import { PluginSettings } from '@/components/plugins/PluginSettings';
import { resolvePublicApiBaseUrl } from '@/lib/fleet-flags';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('metadata.pages');
    return { title: t('pluginSettings') };
}

interface PluginDetailPageProps {
    params: Promise<{ pluginId: string }>;
}

export default async function PluginDetailPage({ params }: PluginDetailPageProps) {
    const { pluginId } = await params;
    let plugin;

    try {
        plugin = await pluginsAPI.get(pluginId);
    } catch (error) {
        notFoundOrThrow(error);
    }

    let oauthConnection: OAuthConnectionInfo | null | undefined;
    if (plugin.capabilities.includes('oauth')) {
        try {
            oauthConnection = await oauthAPI.checkConnection(plugin.pluginId);
        } catch {
            oauthConnection = null;
        }
    }

    let deviceAuthStatus = null;
    if (plugin.capabilities.includes('device-auth')) {
        try {
            deviceAuthStatus = await deviceAuthAPI.getStatus(plugin.pluginId);
        } catch {
            deviceAuthStatus = null;
        }
    }

    return (
        <div className="w-full">
            <PluginSettings
                plugin={plugin}
                oauthConnection={oauthConnection}
                deviceAuthStatus={deviceAuthStatus}
                apiBaseUrl={resolvePublicApiBaseUrl()}
            />
        </div>
    );
}
