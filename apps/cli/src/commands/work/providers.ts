import { CommandRefusal } from '../../utils/script-command';

interface Provider {
    id: string;
    name: string;
    enabled: boolean;
}

/** The ids a person can name. */
export function idsOf(providers: Provider[]): string {
    return providers
        .filter((provider) => provider.enabled)
        .map((provider) => provider.id)
        .join(', ');
}

/** The provider named on the command line, once it is known and configured. */
export function requireProvider<T extends Provider>(
    { option, kind, id }: { option: string; kind: string; id: string },
    providers: T[],
): T {
    const provider = providers.find((candidate) => candidate.id === id);
    if (!provider) {
        const known = idsOf(providers) || 'none is configured';
        throw new CommandRefusal(
            'invalid',
            `${option}: there is no ${kind} "${id}". Use one of: ${known}.`,
            { option },
        );
    }
    if (!provider.enabled) {
        throw new CommandRefusal(
            'operation_failed',
            `${provider.name} is not configured. Configure it in Settings > Plugins.`,
        );
    }
    return provider;
}
