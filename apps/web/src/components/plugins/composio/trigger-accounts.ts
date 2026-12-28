import {
    type ActionResult,
    listComposioConnectedAccounts,
    listComposioToolkits,
} from '@/app/actions/plugins';
import type { ComposioToolkit } from '@/lib/api/plugins-capabilities/composio';

const ACTIVE_STATUS = 'ACTIVE';
const TOOLKIT_LIMIT = 200;

/** A connected account a trigger can be bound to. */
export interface TriggerAccount {
    id: string;
    toolkitSlug: string;
    toolkitName: string;
}

function nameOfToolkit(slug: string, toolkits: readonly ComposioToolkit[]): string {
    const wanted = slug.toUpperCase();
    const toolkit = toolkits.find((candidate) => candidate.slug.toUpperCase() === wanted);
    return toolkit?.name || slug;
}

/** Without the names of the services an account goes by the slug of its service. */
export async function loadTriggerAccounts(): Promise<ActionResult<TriggerAccount[]>> {
    const [connected, toolkits] = await Promise.all([
        listComposioConnectedAccounts(),
        listComposioToolkits(TOOLKIT_LIMIT),
    ]);
    if (!connected.success || !connected.data) return { success: false };
    const accounts: TriggerAccount[] = [];
    for (const { id, status, toolkitSlug } of connected.data) {
        if (status !== ACTIVE_STATUS || !toolkitSlug) continue;
        const toolkitName = nameOfToolkit(toolkitSlug, toolkits.data ?? []);
        accounts.push({ id, toolkitSlug, toolkitName });
    }
    return { success: true, data: accounts };
}
