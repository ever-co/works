'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
    agentApprovalsAPI,
    type AgentActionProposal,
    type ApproveAllAgentApprovalsResult,
} from '@/lib/api/agent-approvals';
import { heldActionChangeIn, type HeldActionApproval } from '@/lib/api/held-action-change';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

// Security: defense-in-depth auth guard at the web layer. All approval
// server actions forward to the JWT-protected API; this rejects
// unauthenticated callers before any request is issued, matching the
// pattern in missions.ts / comparisons.ts.
async function requireApprovalAuth() {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }
}

// The approval queue surfaces on the dashboard home; bust its cache
// whenever a decision lands so the block reflects the new state.
function revalidateApprovalSurfaces() {
    revalidatePath('/[locale]/(dashboard)/(home)', 'page');
}

export async function approveProposalAction(id: string): Promise<AgentActionProposal> {
    await requireApprovalAuth();
    const row = await agentApprovalsAPI.approve(id);
    revalidateApprovalSurfaces();
    return row;
}

/** One proposal of mine, whatever its state; null when it is gone or can't be read. */
export async function getApprovalAction(id: string): Promise<AgentActionProposal | null> {
    await requireApprovalAuth();
    return agentApprovalsAPI.get(id);
}

/**
 * Approves an action its safety level had stopped, which is then carried out. When something
 * changed since, the answer names the change instead of throwing: production hides the text of a
 * thrown error.
 */
export async function approveHeldActionAction(
    id: string,
    confirmedChange?: string | null,
): Promise<HeldActionApproval> {
    await requireApprovalAuth();
    try {
        await agentApprovalsAPI.approve(id, confirmedChange);
    } catch (error) {
        const staleReason = heldActionChangeIn(error);
        if (!staleReason) throw error;
        return { ok: false, staleReason };
    }
    revalidateApprovalSurfaces();
    return { ok: true };
}

export async function rejectProposalAction(id: string): Promise<AgentActionProposal> {
    await requireApprovalAuth();
    const row = await agentApprovalsAPI.reject(id);
    revalidateApprovalSurfaces();
    return row;
}

/**
 * Bulk-approve pending proposals via the single `approve-all` API
 * endpoint — ONE write (one throttle hit) no matter how many rows are
 * queued. `ids` optionally narrows the batch to what the caller sees;
 * concurrently-decided rows are skipped server-side and reported in
 * the returned counts. Cache is busted once at the end.
 */
export async function approveAllProposalsAction(
    ids?: string[],
): Promise<ApproveAllAgentApprovalsResult> {
    await requireApprovalAuth();
    const result = await agentApprovalsAPI.approveAll(ids);
    revalidateApprovalSurfaces();
    return result;
}
