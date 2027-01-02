'use server';

import { revalidatePath } from 'next/cache';
import {
    orgMembersAPI,
    type OrgInvitation,
    type OrgMember,
    type OrgMemberRole,
} from '@/lib/api/org-members';
import { ApiResponseError } from '@/lib/api/server-api';
import { accountRequiredMessageOf } from '@/lib/anonymous/account-required';

export type InviteResult =
    { status: 'sent'; invitation: OrgInvitation } | { status: 'error'; code: InviteErrorCode };

/**
 * The failures a person inviting a colleague can actually hit. Each needs a
 * different sentence, so they are carried as codes rather than collapsed into
 * one "could not invite".
 */
export type InviteErrorCode =
    | 'invitation_already_pending'
    | 'user_already_a_member'
    | 'user_added_directly'
    | 'invalid_email'
    | 'organization_has_no_tenant'
    | 'account_required'
    | 'seat_limit_reached'
    | 'forbidden'
    | 'unknown';

/** The error name the API gives a full seat allowance, with a 402 (seat-limit.filter.ts). */
const SEAT_LIMIT_ERROR = 'SeatLimitExceeded';

/** A refusal the API marks by its status and error name rather than by its message. */
function refusalCodeOf(error: unknown): InviteErrorCode | undefined {
    if (!(error instanceof ApiResponseError)) return undefined;
    const isPaymentRequired = error.statusCode === 402;
    const isSeatLimit = error.details?.error === SEAT_LIMIT_ERROR;
    if (isPaymentRequired && isSeatLimit) return 'seat_limit_reached';
    if (error.statusCode === 403) return 'forbidden';
    return undefined;
}

function classify(error: unknown): InviteErrorCode {
    if (accountRequiredMessageOf(error)) return 'account_required';
    const message = error instanceof Error ? error.message : String(error ?? '');
    const known: InviteErrorCode[] = [
        'invitation_already_pending',
        'user_already_a_member',
        'user_added_directly',
        'invalid_email',
        'organization_has_no_tenant',
    ];
    const namedInMessage = known.find((code) => message.includes(code));
    if (namedInMessage) return namedInMessage;
    return refusalCodeOf(error) ?? 'unknown';
}

function revalidateOrgSettings(): void {
    revalidatePath('/settings/organization');
}

export async function inviteToOrganizationAction(
    orgId: string,
    email: string,
    invitedName?: string,
): Promise<InviteResult> {
    try {
        const invitation = await orgMembersAPI.invite(orgId, email, invitedName);
        revalidateOrgSettings();
        return { status: 'sent', invitation };
    } catch (error) {
        // `user_added_directly` is a SUCCESS the API reports as a 400: the
        // person was already in the tenant, so they were put on the roster
        // instead of being mailed a token they did not need. Revalidate so
        // the new roster row appears.
        const code = classify(error);
        if (code === 'user_added_directly') {
            revalidateOrgSettings();
        }
        return { status: 'error', code };
    }
}

export async function revokeOrgInvitationAction(
    orgId: string,
    invitationId: string,
): Promise<void> {
    await orgMembersAPI.revokeInvitation(orgId, invitationId);
    revalidateOrgSettings();
}

export async function removeOrgMemberAction(orgId: string, userId: string): Promise<void> {
    await orgMembersAPI.removeMember(orgId, userId);
    revalidateOrgSettings();
}

export type RoleErrorCode = 'roleForbidden' | 'roleMemberGone' | 'roleFailed';

export type RoleResult =
    { status: 'saved'; role: OrgMemberRole } | { status: 'error'; code: RoleErrorCode };

/** The API's word for somebody who left the roster since the list was drawn. */
const NOT_A_MEMBER = 'not_a_member';

function classifyRoleRefusal(error: unknown): RoleErrorCode {
    if (!(error instanceof ApiResponseError)) return 'roleFailed';
    if (error.statusCode === 403) return 'roleForbidden';
    if (error.message.includes(NOT_A_MEMBER)) return 'roleMemberGone';
    return 'roleFailed';
}

/** Makes somebody an admin of the Organization, or a member again. The API lets the owner only. */
export async function changeOrgMemberRoleAction(
    orgId: string,
    userId: string,
    role: OrgMemberRole,
): Promise<RoleResult> {
    try {
        await orgMembersAPI.updateRole(orgId, userId, role);
        revalidateOrgSettings();
        return { status: 'saved', role };
    } catch (error) {
        return { status: 'error', code: classifyRoleRefusal(error) };
    }
}

export async function listOrgMembersAction(orgId: string): Promise<{
    members: OrgMember[];
    invitations: OrgInvitation[];
}> {
    const [members, invitations] = await Promise.all([
        orgMembersAPI.listMembers(orgId),
        orgMembersAPI.listInvitations(orgId),
    ]);
    return { members, invitations };
}
