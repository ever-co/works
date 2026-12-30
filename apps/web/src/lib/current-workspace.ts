import { headers } from 'next/headers';
import {
    BROWSER_WORKSPACE_SCOPE_HEADER,
    buildWorkspaceHref,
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

/**
 * The address for a page that sends the visitor on to another one. Without the Organization in it,
 * a typed or bookmarked address of an Organization would end in the personal workspace.
 */
export async function inCurrentWorkspace(href: string): Promise<string> {
    return buildWorkspaceHref(await currentWorkspace(), href);
}
