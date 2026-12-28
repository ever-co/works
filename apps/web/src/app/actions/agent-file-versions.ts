'use server';

import { revalidatePath } from 'next/cache';
import {
    agentsAPI,
    type AgentFileBody,
    type AgentFileName,
    type AgentFileVersionPage,
    type AgentFileVersionText,
    type AgentContextLoad,
    type RestoredAgentFile,
} from '@/lib/api/agents';
import { getAuthFromCookie } from '@/lib/auth';

/**
 * The versions of an Agent's instruction files. Every action answers with data, also when it
 * fails: a production build hides the message of an error a Server Action throws.
 */
export type AgentFileResult<T> = { ok: true; data: T } | { ok: false; message: string };

async function answer<T>(ask: () => Promise<T>): Promise<AgentFileResult<T>> {
    const user = await getAuthFromCookie();
    if (!user) return { ok: false, message: 'Authentication required' };
    try {
        return { ok: true, data: await ask() };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, message };
    }
}

export async function readAgentFileAction(
    id: string,
    name: AgentFileName,
): Promise<AgentFileResult<AgentFileBody>> {
    return answer(() => agentsAPI.readFile(id, name));
}

export async function readAgentContextLoadAction(
    id: string,
): Promise<AgentFileResult<AgentContextLoad>> {
    return answer(() => agentsAPI.readContextLoad(id));
}

export async function listAgentFileVersionsAction(
    id: string,
    name: AgentFileName,
    offset = 0,
): Promise<AgentFileResult<AgentFileVersionPage>> {
    return answer(() => agentsAPI.listFileVersions(id, name, offset));
}

export async function readAgentFileVersionAction(
    id: string,
    name: AgentFileName,
    versionId: string,
): Promise<AgentFileResult<AgentFileVersionText>> {
    return answer(() => agentsAPI.readFileVersion(id, name, versionId));
}

export async function keepAgentFileVersionAction(
    id: string,
    name: AgentFileName,
    body: string,
): Promise<AgentFileResult<{ kept: true }>> {
    return answer(() => agentsAPI.keepFileVersion(id, name, body));
}

export async function restoreAgentFileVersionAction(
    id: string,
    name: AgentFileName,
    versionId: string,
): Promise<AgentFileResult<RestoredAgentFile>> {
    const result = await answer(() => agentsAPI.restoreFileVersion(id, name, versionId));
    if (result.ok) revalidatePath(`/agents/${id}/instructions`);
    return result;
}
