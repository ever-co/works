import type { DeployProvider } from '@/lib/api';
import { readWebsiteDeployments } from '@/lib/works/website-deployments.server';
import { DeploymentHistoryCard } from './DeploymentHistoryCard';

interface DeploymentHistoryProps {
    workId: string;
    providers: readonly DeployProvider[];
    /** The page reads itself again while a deployment runs, and the history with it. */
    isDeploying: boolean;
    canDeploy: boolean;
}

/** The last deployments of a website, read on the server: a row holds more than the browser may see. */
export async function DeploymentHistory({
    workId,
    providers,
    isDeploying,
    canDeploy,
}: DeploymentHistoryProps) {
    const deployments = await readWebsiteDeployments(workId, providers);
    return (
        <DeploymentHistoryCard
            workId={workId}
            deployments={deployments}
            isDeploying={isDeploying}
            canDeploy={canDeploy}
        />
    );
}
