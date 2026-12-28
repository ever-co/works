import { Suspense } from 'react';
import { appRuntimeAPI } from '@/lib/api/app-runtime';
import { AppHealthCard, AppHealthCardLoading } from './AppHealthCard';

export interface AppHealthSectionProps {
    workId: string;
    /** Whether the member can open the Deploy tab. */
    canDeploy: boolean;
}

/**
 * APW-06 T40: the App status card with its own read. For a live App `GET app-status` asks the Git
 * host about the repository (the Source link), and the rest of the Overview must not wait for that.
 */
export function AppHealthSection(props: AppHealthSectionProps) {
    return (
        <Suspense fallback={<AppHealthCardLoading />}>
            <AppHealthRead {...props} />
        </Suspense>
    );
}

/** A failed read says so in the card. */
export async function AppHealthRead({ workId, canDeploy }: AppHealthSectionProps) {
    const status = await appRuntimeAPI.getAppStatus(workId).catch(() => null);
    return <AppHealthCard workId={workId} status={status} canDeploy={canDeploy} />;
}
