'use server';

import { revalidatePath } from 'next/cache';
import type { EmailSendPolicyOverride } from '@ever-works/contracts';
import { organizationAgentEmailAPI } from '@/lib/api/organization-agent-email';
import { ApiResponseError } from '@/lib/api/server-api';
import { demoErrorKey } from '@/lib/demo/demo-errors';
import { NoAnswerError } from '@/lib/no-answer-error';
import type {
    OrganizationAgentMailRow,
    OrganizationSendPolicyView,
} from '@/lib/organization-email-policy';

/**
 * Agent e-mail of an organization: read and change its rules, and list which
 * Agents follow them. A failure is data the page words itself; a message of
 * the API reaches the page only when it was written for the person.
 */

const AGENT_INBOX_PAGE = '/[locale]/(dashboard)/agents/[id]/inbox';

export type LoadSendPolicyResult = { ok: true; view: OrganizationSendPolicyView } | { ok: false };

export type SaveSendPolicyResult =
    | { ok: true; view: OrganizationSendPolicyView }
    | { ok: false; error: 'forbidden' }
    | { ok: false; error: 'failed'; message: string | null };

export type ListAgentMailResult = { ok: true; agents: OrganizationAgentMailRow[] } | { ok: false };

function saveFailure(error: unknown): SaveSendPolicyResult {
    if (error instanceof NoAnswerError) {
        return { ok: false, error: 'failed', message: error.message };
    }
    if (!(error instanceof ApiResponseError)) return { ok: false, error: 'failed', message: null };
    if (demoErrorKey(error.code)) return { ok: false, error: 'failed', message: error.message };
    if (error.statusCode === 403) return { ok: false, error: 'forbidden' };
    return { ok: false, error: 'failed', message: null };
}

export async function loadOrganizationSendPolicyAction(
    organizationSlug: string,
): Promise<LoadSendPolicyResult> {
    try {
        const view = await organizationAgentEmailAPI.getPolicy(organizationSlug);
        return { ok: true, view };
    } catch (error) {
        console.error('loadOrganizationSendPolicyAction failed:', error);
        return { ok: false };
    }
}

export async function saveOrganizationSendPolicyAction(
    organizationSlug: string,
    changes: EmailSendPolicyOverride,
): Promise<SaveSendPolicyResult> {
    try {
        const view = await organizationAgentEmailAPI.updatePolicy(organizationSlug, changes);
        revalidatePath(AGENT_INBOX_PAGE, 'page');
        return { ok: true, view };
    } catch (error) {
        console.error('saveOrganizationSendPolicyAction failed:', error);
        return saveFailure(error);
    }
}

export async function listOrganizationAgentMailAction(
    organizationSlug: string,
): Promise<ListAgentMailResult> {
    try {
        const agents = await organizationAgentEmailAPI.listAgents(organizationSlug);
        return { ok: true, agents };
    } catch (error) {
        console.error('listOrganizationAgentMailAction failed:', error);
        return { ok: false };
    }
}
