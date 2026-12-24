import { headers } from 'next/headers';
import {
    BROWSER_WORKSPACE_SCOPE_HEADER,
    parseWorkspaceSelector,
    type WorkspaceScope,
} from '@/lib/workspace-scope';

/** The workspace the visitor is in, as the proxy read it from the address. */
export async function currentWorkspace(): Promise<WorkspaceScope> {
    try {
        return parseWorkspaceSelector((await headers()).get(BROWSER_WORKSPACE_SCOPE_HEADER));
    } catch {
        return { kind: 'personal' };
    }
}
