'use server';

import { membersAPI, WorkMember, AssignableMemberRole } from '@/lib/api';
import { ApiResponseError } from '@/lib/api/server-api';
import { revalidatePath } from 'next/cache';
// Security: server actions are reachable as POST endpoints via the
// `Next-Action` header, so every exported action must independently verify
// authentication at the Next.js layer before proxying to backend
// membership-mutation endpoints — UI gating alone is not a security boundary.
// Mirrors works.ts / work-proposals.ts / items.ts.
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

interface ActionResult {
    status: 'success' | 'error';
    message?: string;
    member?: WorkMember;
}

export async function inviteMember(
    workId: string,
    email: string,
    role: AssignableMemberRole,
): Promise<ActionResult> {
    // Security: independently verify authentication before any membership mutation.
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.members');
    try {
        const result = await membersAPI.invite(workId, { email, role });

        if (result.status === 'success') {
            revalidatePath(`/works/${workId}/members`);
            return { status: 'success', member: result.member };
        }

        return { status: 'error', message: t('invite.errors.failed') };
    } catch (error: any) {
        return {
            status: 'error',
            message: error?.message || t('invite.errors.failed'),
        };
    }
}

export async function updateMemberRole(
    workId: string,
    memberId: string,
    role: AssignableMemberRole,
): Promise<ActionResult> {
    // Security: independently verify authentication before any membership mutation.
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.members');
    try {
        const result = await membersAPI.updateRole(workId, memberId, { role });

        if (result.status === 'success') {
            revalidatePath(`/works/${workId}/members`);
            return { status: 'success', member: result.member };
        }

        return { status: 'error', message: t('errors.updateFailed') };
    } catch (error: any) {
        return {
            status: 'error',
            message: error?.message || t('errors.updateFailed'),
        };
    }
}

export async function removeMember(workId: string, memberId: string): Promise<ActionResult> {
    // Security: independently verify authentication before any membership mutation.
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.members');
    try {
        const result = await membersAPI.remove(workId, memberId);

        if (result.status === 'success') {
            revalidatePath(`/works/${workId}/members`);
            return { status: 'success' };
        }

        return { status: 'error', message: t('errors.removeFailed') };
    } catch (error: any) {
        return {
            status: 'error',
            message: error?.message || t('errors.removeFailed'),
        };
    }
}

/** Why the API refused, in the page's language: its own text is English and names no next step. */
function leaveRefusalKey(error: unknown): 'errors.owner' | 'errors.notMember' | 'errors.failed' {
    if (!(error instanceof ApiResponseError)) return 'errors.failed';
    if (error.statusCode === 400) return 'errors.owner';
    const isNotMember = error.statusCode === 403 || error.statusCode === 404;
    if (isNotMember) return 'errors.notMember';
    return 'errors.failed';
}

export async function leaveWork(workId: string): Promise<ActionResult> {
    // Security: independently verify authentication before any membership mutation.
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.leave');
    try {
        const result = await membersAPI.leave(workId);

        // No revalidatePath: it draws the open page again at once, and that page belongs to a
        // Work this person can no longer read, so they would see "not found" before the list.
        if (result.status === 'success') {
            return { status: 'success' };
        }

        return { status: 'error', message: t('errors.failed') };
    } catch (error) {
        return { status: 'error', message: t(leaveRefusalKey(error)) };
    }
}
