import ora from 'ora';
import {
    getApiService,
    type DeployProviderInfo,
    type GitProviderConnectionInfo,
} from '../../services/api.service';
import { WEB_URL } from '../../utils/constants';
import { asksNothing, CommandRefusal, type ScriptOptions } from '../../utils/script-command';
import { loadDeployProviders } from './deploy-providers';
import { requireProvider } from './providers';
import { WorkPromptService, type GitProviderChoice } from './work-prompt.service';

export interface GitProviderState extends GitProviderChoice {
    connectionInfo: GitProviderConnectionInfo | null;
}

export interface WorkProviders {
    git: GitProviderState[];
    deploy: DeployProviderInfo[];
}

async function loadGitProviders(): Promise<GitProviderState[]> {
    const apiService = getApiService();
    const { providers } = await apiService.getGitProviders();
    return Promise.all(
        providers.map(async ({ id, name, enabled }) => {
            const connectionInfo = await apiService
                .checkGitProviderConnection(id)
                .catch(() => null);
            return {
                id,
                name,
                enabled,
                connected: connectionInfo?.connected ?? false,
                username: connectionInfo?.username,
                connectionInfo,
            };
        }),
    );
}

async function loadWithSpinner(options: DeployProviderRequest): Promise<WorkProviders> {
    const spinner = ora('Fetching providers...').start();
    try {
        const isDeployProviderNamed = options.deployProvider !== undefined;
        const [git, deploy] = await Promise.all([
            loadGitProviders(),
            loadDeployProviders(isDeployProviderNamed),
        ]);
        spinner.succeed('Providers loaded');
        return { git, deploy };
    } catch (error) {
        spinner.fail('Failed to fetch providers');
        throw error;
    }
}

/** What a new Work can use. Without a configured Git provider there can be none. */
export async function loadProviders(options: DeployProviderRequest): Promise<WorkProviders> {
    const providers = await loadWithSpinner(options);
    if (providers.git.length === 0) {
        throw new CommandRefusal(
            'operation_failed',
            'No git providers are configured. Please configure a git provider in Settings > Plugins.',
        );
    }
    if (!providers.git.some((provider) => provider.enabled)) {
        throw new CommandRefusal(
            'operation_failed',
            'No git providers are enabled. Please configure a git provider in Settings > Plugins.',
        );
    }
    return providers;
}

const CONNECT_HINT = `Go to ${WEB_URL} to connect your git provider account.`;

function requireConnection(provider: GitProviderState): GitProviderState {
    if (provider.connected) {
        return provider;
    }
    throw new CommandRefusal(
        'operation_failed',
        `The selected git provider "${provider.name}" is not connected.\n  ${CONNECT_HINT}`,
    );
}

interface GitProviderRequest extends ScriptOptions {
    gitProvider?: string;
}

export function connectedOnly(providers: GitProviderState[]): GitProviderState[] {
    return providers.filter((provider) => provider.enabled && provider.connected);
}

/** Stops when no Git account is connected: a generation writes to a repository. */
export async function requireGitConnection(): Promise<void> {
    const providers = await loadGitProviders();
    if (connectedOnly(providers).length > 0) {
        return;
    }
    throw new CommandRefusal(
        'operation_failed',
        `No git provider is connected. Please connect your account.\n  ${CONNECT_HINT}`,
    );
}

/** The named, picked or only connected Git provider. Null when several are and nobody chose. */
export async function chooseGitProvider(
    providers: GitProviderState[],
    options: GitProviderRequest,
): Promise<GitProviderState | null> {
    if (options.gitProvider !== undefined) {
        const named = { option: '--git-provider', kind: 'git provider', id: options.gitProvider };
        return requireConnection(requireProvider(named, providers));
    }
    if (!asksNothing(options)) {
        const id = await new WorkPromptService().promptGitProviderSelection(providers);
        return requireConnection(providers.find((provider) => provider.id === id)!);
    }

    const usable = connectedOnly(providers);
    if (usable.length === 0) {
        throw new CommandRefusal(
            'operation_failed',
            `No git provider is connected. ${CONNECT_HINT}`,
        );
    }
    if (usable.length > 1) {
        return null;
    }
    return usable[0];
}

interface DeployProviderRequest extends ScriptOptions {
    deployProvider?: string;
}

/** The named or picked deploy provider. Without one the API takes the usual one of the account. */
export async function chooseDeployProvider(
    providers: DeployProviderInfo[],
    options: DeployProviderRequest,
): Promise<string | undefined> {
    if (options.deployProvider !== undefined) {
        const named = {
            option: '--deploy-provider',
            kind: 'deploy provider',
            id: options.deployProvider,
        };
        return requireProvider(named, providers).id;
    }
    const isAsked = providers.length > 0 && !asksNothing(options);
    if (!isAsked) {
        return undefined;
    }
    const choices = providers.map(({ id, name, enabled }) => ({ id, name, enabled }));
    const picked = await new WorkPromptService().promptDeployProviderSelection(choices);
    return picked ?? undefined;
}
