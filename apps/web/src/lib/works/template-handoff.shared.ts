import type { WorkBlueprintEntry } from '@/lib/api/work-templates';

interface GitProviderChoice {
    provider: { id: string; enabled: boolean };
    connectionInfo: { connected: boolean } | null;
}

interface DeployProviderChoice {
    id: string;
    enabled: boolean;
    configured?: boolean;
}

const TEMPLATE_SLUG_MAX_LENGTH = 200;

/** The `?template=` of `/works/new`; an address may name it twice, the first one counts. */
export function readTemplateParam(value: string | string[] | undefined): string {
    const [first = ''] = [value].flat();
    return first.trim().slice(0, TEMPLATE_SLUG_MAX_LENGTH);
}

/** The Git provider a template asks for, when the person has it connected. */
export function connectedGitProviderOf(
    blueprint: WorkBlueprintEntry | null | undefined,
    providers: readonly GitProviderChoice[],
): string | null {
    const wanted = blueprint?.gitProvider;
    const listed = providers.find((entry) => entry.provider.id === wanted);
    if (!listed?.provider.enabled || !listed.connectionInfo?.connected) {
        return null;
    }
    return listed.provider.id;
}

/** The deploy provider a template asks for, when it is ready to use. */
export function configuredDeployProviderOf(
    blueprint: WorkBlueprintEntry | null | undefined,
    providers: readonly DeployProviderChoice[],
): string | null {
    const wanted = blueprint?.deployProvider;
    const listed = providers.find((entry) => entry.id === wanted);
    if (!listed?.enabled || !listed.configured) {
        return null;
    }
    return listed.id;
}
