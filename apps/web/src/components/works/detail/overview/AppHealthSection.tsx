import { cache, Suspense } from 'react';
import type { AppRuntimeState } from '@ever-works/contracts';
import { appRuntimeAPI } from '@/lib/api/app-runtime';
import { AppHealthCard, AppHealthCardLoading } from './AppHealthCard';

export interface AppHealthSectionProps {
    workId: string;
    /** Whether the member can open the Deploy tab. */
    canDeploy: boolean;
}

/** One answer per page load, so that the card and the "Deploy Status" tile say the same. */
const readAppStatus = cache((workId: string) =>
    appRuntimeAPI.getAppStatus(workId).catch(() => null),
);

/** The state alone, for the "Deploy Status" tile. `null` when it could not be read. */
export async function readAppRuntimeState(workId: string): Promise<AppRuntimeState | null> {
    const status = await readAppStatus(workId);
    return status?.state ?? null;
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
    const status = await readAppStatus(workId);
    return <AppHealthCard workId={workId} status={status} canDeploy={canDeploy} />;
}
