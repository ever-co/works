import { getApiService, type DeployProviderInfo } from '../../services/api.service';

/**
 * The deploy providers of the account. A command goes on without them, except when one is named
 * on the command line: then a list that cannot be read is an error, never a wrong name.
 */
export async function loadDeployProviders(isNamed: boolean): Promise<DeployProviderInfo[]> {
    try {
        const { providers } = await getApiService().getDeployProviders();
        return providers ?? [];
    } catch (error) {
        if (isNamed) {
            throw error;
        }
        return [];
    }
}
