'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { agentsAPI } from '@/lib/api/agents';
import { ApiResponseError } from '@/lib/api/server-api';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

/** Returned as data, not thrown: Next.js redacts Server Action error messages in production. */
export type CreateReadyMadeAgentResult =
    | { success: true; agentId: string }
    | { success: false; reason: 'nameTaken' | 'setupFailed' | 'createFailed' }
    /** The Agent is not complete and is still there: its owner has to delete it. */
    | { success: false; reason: 'setupLeft'; agentId: string };

const SETUP_FAILED_CODE = 'agent_template_setup_failed';

/** The API created the Agent, could not finish it, and took it away again if it could. */
function setupFailureOf(error: unknown): CreateReadyMadeAgentResult | null {
    if (!(error instanceof ApiResponseError)) return null;
    if (error.code !== SETUP_FAILED_CODE) return null;
    const left = error.details?.agentLeft as { id?: unknown } | null | undefined;
    if (typeof left?.id === 'string') {
        return { success: false, reason: 'setupLeft', agentId: left.id };
    }
    return { success: false, reason: 'setupFailed' };
}

/** Creates the caller's own Agent from a ready-made one: a draft that asks before it acts. */
export async function createReadyMadeAgentAction(
    slug: string,
): Promise<CreateReadyMadeAgentResult> {
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);
    try {
        const agent = await agentsAPI.createFromTemplate(slug);
        revalidatePath('/agents');
        return { success: true, agentId: agent.id };
    } catch (error) {
        const isNameTaken = error instanceof ApiResponseError && error.statusCode === 409;
        if (isNameTaken) return { success: false, reason: 'nameTaken' };
        console.error('Failed to create a ready-made Agent:', error);
        const setupFailure = setupFailureOf(error);
        if (setupFailure?.success === false) {
            revalidatePath('/agents');
            return setupFailure;
        }
        return { success: false, reason: 'createFailed' };
    }
}
