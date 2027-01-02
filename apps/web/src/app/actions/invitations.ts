'use server';

import { revalidatePath } from 'next/cache';
import { getTranslations } from 'next-intl/server';
import {
    invitationsAPI,
    type CreateInvitationDto,
    type CreateInvitationResponse,
    type WorkInvitation,
} from '@/lib/api/invitations';
import { ApiResponseError } from '@/lib/api/server-api';
import { accountRequiredMessageOf } from '@/lib/anonymous/account-required';
import { demoErrorMessageOf } from '@/lib/demo/demo-errors';

/** A refusal the invite dialog explains in the page language instead of the generic message. */
export type InvitationRefusalCode = 'forbidden';

export type ActionResult<T> =
    { ok: true; data: T } | { ok: false; error: string; code?: InvitationRefusalCode };

/** The API answers 403 when the member's role on the Work does not allow this invite. */
function createRefusalCodeOf(err: unknown): InvitationRefusalCode | undefined {
    if (!(err instanceof ApiResponseError)) return undefined;
    if (err.statusCode === 403) return 'forbidden';
    return undefined;
}

export async function listInvitations(workId: string): Promise<ActionResult<WorkInvitation[]>> {
    try {
        const res = await invitationsAPI.list(workId);
        return { ok: true, data: res.invitations };
    } catch (err) {
        // Security: log full error server-side only; return generic message to avoid info-leak
        console.error('[invitations] listInvitations error:', err);
        return {
            ok: false,
            error: 'Failed to load invitations. Please try again.',
        };
    }
}

export async function createInvitation(
    workId: string,
    dto: CreateInvitationDto,
): Promise<ActionResult<CreateInvitationResponse>> {
    try {
        const res = await invitationsAPI.create(workId, dto);
        revalidatePath(`/works/${workId}/settings/members`);
        return { ok: true, data: res as unknown as CreateInvitationResponse };
    } catch (err) {
        // Security: log full error server-side only; return generic message to avoid info-leak.
        // A refusal of a demo or temporary account keeps its own text (`serverFetch` translated it).
        console.error('[invitations] createInvitation error:', err);
        const ownText = demoErrorMessageOf(err) ?? accountRequiredMessageOf(err);
        if (ownText) return { ok: false, error: ownText };
        const t = await getTranslations('dashboard.workDetail.members.invite.errors');
        const error = t('failed');
        const code = createRefusalCodeOf(err);
        if (code) return { ok: false, error, code };
        return { ok: false, error };
    }
}

export async function revokeInvitation(
    workId: string,
    invitationId: string,
): Promise<ActionResult<true>> {
    try {
        await invitationsAPI.revoke(workId, invitationId);
        revalidatePath(`/works/${workId}/settings/members`);
        return { ok: true, data: true };
    } catch (err) {
        // Security: log full error server-side only; return generic message to avoid info-leak
        console.error('[invitations] revokeInvitation error:', err);
        const t = await getTranslations('organizations.settings.members.errors');
        return {
            ok: false,
            error: t('revokeFailed'),
        };
    }
}
