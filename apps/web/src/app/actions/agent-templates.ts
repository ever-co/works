'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { agentsAPI } from '@/lib/api/agents';
import { ApiResponseError } from '@/lib/api/server-api';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

/** Returned as data, not thrown: Next.js redacts Server Action error messages in production. */
export type CreateReadyMadeAgentResult =
    { success: true; agentId: string } | { success: false; reason: 'nameTaken' | 'createFailed' };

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
        return { success: false, reason: 'createFailed' };
    }
}
