'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
    inviteToOrganizationAction,
    listOrgMembersAction,
    removeOrgMemberAction,
    revokeOrgInvitationAction,
    type InviteErrorCode,
} from '@/app/actions/dashboard/org-members';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { isLostAnswer, type LostAnswer } from '@/lib/lost-answer';
import type { OrgInvitation, OrgMember, OrgMemberRole } from '@/lib/api/org-members';
import { AccountRequiredNote } from '@/components/anonymous/AccountRequiredNote';
import { OrganizationMemberRole } from './OrganizationMemberRole';

interface Props {
    organizationId: string;
}

type Roster = Awaited<ReturnType<typeof listOrgMembersAction>>;

function whoChangesRolesKey(viewerIsOwner: boolean): 'rolesOwnerNote' | 'rolesReaderNote' {
    if (viewerIsOwner) return 'rolesOwnerNote';
    return 'rolesReaderNote';
}

/**
 * Invite people into an Organization, and manage who is already in it.
 *
 * Implements the members half of
 * `docs/specs/features/tenants-and-organizations/spec.md` §6.4, which
 * deferred it to v1.1.
 *
 * 🛑 Worth knowing while reading this: membership is TENANT-wide. Someone
 * invited to one Organization can see every Organization in that Tenant —
 * the owner accepted that explicitly for v1 rather than take on rewriting
 * `ensureMember`, `listForUser`, `ScopeOwnershipGuard` and the scope-stamping
 * read side. The copy below says so out loud rather than letting people
 * discover it.
 */
export function OrganizationMembersSection({ organizationId }: Props) {
    const t = useTranslations('organizations.settings.members');
    const tRequired = useTranslations('anonymousAccount.required');
    const tErrors = useTranslations('errors.global');
    const answerOf = useAnswerOf();
    const [pending, startTransition] = useTransition();
    const [isInviting, setIsInviting] = useState(false);
    const [email, setEmail] = useState('');
    const [members, setMembers] = useState<OrgMember[]>([]);
    const [invitations, setInvitations] = useState<OrgInvitation[]>([]);
    const [loading, setLoading] = useState(true);
    const [rosterProblem, setRosterProblem] = useState<string | null>(null);

    // An answer about the organization somebody has left meanwhile must not show its people here.
    const shownOrganization = useRef(organizationId);

    const readRoster = () => answerOf(listOrgMembersAction(organizationId), { canRepeat: true });

    const showRoster = (data: Roster | LostAnswer) => {
        setLoading(false);
        if (isLostAnswer(data)) {
            setRosterProblem(data.error);
            return;
        }
        setRosterProblem(null);
        setMembers(data.members);
        setInvitations(data.invitations);
    };

    const refresh = () => {
        startTransition(async () => {
            const data = await readRoster();
            if (shownOrganization.current === organizationId) showRoster(data);
        });
    };

    useEffect(() => {
        // 🛑 Clear before fetching, and ignore a response for an org we have
        // since navigated away from.
        //
        // Switching organizations left the PREVIOUS org's roster on screen
        // until the new fetch resolved — so for a second or two the panel
        // showed real people who are not in the org named above them, with a
        // Remove button next to each. Acting on that stale list removes
        // somebody from an org you are not looking at.
        //
        // The `cancelled` flag also handles the out-of-order case: switch A→B→A
        // quickly and B's slower response would otherwise land last and win.
        let cancelled = false;
        shownOrganization.current = organizationId;
        setLoading(true);
        setMembers([]);
        setInvitations([]);
        setRosterProblem(null);

        startTransition(async () => {
            const data = await readRoster();
            if (cancelled) return;
            showRoster(data);
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [organizationId]);

    const handleInvite = () => {
        const trimmed = email.trim();
        if (!trimmed || pending) return;
        setIsInviting(true);
        startTransition(async () => {
            const result = await answerOf(inviteToOrganizationAction(organizationId, trimmed));
            if (isLostAnswer(result)) {
                toast.error(result.error);
            } else if (result.status === 'sent') {
                toast.success(t('inviteSent', { email: trimmed }));
                setEmail('');
            } else if (result.code === 'user_added_directly') {
                // A 400 that is really a success — see the action's comment.
                toast.success(t('addedDirectly', { email: trimmed }));
                setEmail('');
            } else if (result.code === 'account_required') {
                toast.error(tRequired('share'));
            } else {
                toast.error(t(`errors.${result.code}` as never));
            }
            setIsInviting(false);
            refresh();
        });
    };

    // Roster row ids belong to one Organization, so an answer that arrives after a switch to
    // another one changes nothing there.
    const showNewRole = (memberId: string, role: OrgMemberRole) => {
        setMembers((shown) => shown.map((m) => (m.id === memberId ? { ...m, role } : m)));
    };

    const pendingInvites = invitations.filter((i) => i.status === 'pending');
    const viewerIsOwner = members.some((m) => m.isOwner && m.isSelf);
    const hasMembers = !loading && members.length > 0;
    const isRosterEmpty = !loading && !rosterProblem && members.length === 0;

    return (
        <section className="space-y-4" data-testid="org-members-section">
            <div>
                <h3 className="text-lg font-medium">{t('title')}</h3>
                <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                    {t('subtitle')}
                </p>
            </div>

            <AccountRequiredNote action="share" />

            <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
                <div className="flex-1 min-w-0">
                    <label htmlFor="org-invite-email" className="block text-xs mb-1">
                        {t('emailLabel')}
                    </label>
                    <input
                        id="org-invite-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={t('emailPlaceholder')}
                        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                        data-testid="org-invite-email"
                    />
                </div>
                <Button
                    onClick={handleInvite}
                    disabled={!email.trim() || pending}
                    loading={isInviting}
                    data-testid="org-invite-submit"
                    className="shrink-0"
                >
                    {t('inviteCta')}
                </Button>
            </div>

            <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                {t('tenantWideNote')}
            </p>

            <div>
                <h4 className="text-sm font-medium mb-2">{t('membersHeading')}</h4>
                {loading && (
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t('loading')}
                    </p>
                )}
                {rosterProblem && (
                    <div role="alert" className="text-sm text-danger">
                        {rosterProblem}{' '}
                        <button
                            type="button"
                            onClick={refresh}
                            disabled={pending}
                            className="underline disabled:opacity-50"
                        >
                            {tErrors('tryAgain')}
                        </button>
                    </div>
                )}
                {isRosterEmpty && (
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t('noMembers')}
                    </p>
                )}
                {hasMembers && (
                    <p className="mb-2 text-xs text-text-secondary dark:text-text-secondary-dark">
                        {t('rolesNote')} {t(whoChangesRolesKey(viewerIsOwner))}
                    </p>
                )}
                {hasMembers && (
                    <ul className="divide-y divide-border" data-testid="org-members-list">
                        {members.map((m) => (
                            <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                                {/* Identity comes from the API, which resolves it
                                    from `users`. Rendering `m.userId` showed a raw
                                    UUID — unusable for the one decision this list
                                    exists to support. The id remains the fallback
                                    only if the User row has genuinely vanished. */}
                                <span
                                    dir="auto"
                                    className="min-w-0 text-sm [overflow-wrap:anywhere]"
                                >
                                    {m.username ?? m.email ?? m.userId}
                                </span>
                                <div className="flex shrink-0 items-center gap-3">
                                    {!m.isOwner && (
                                        <OrganizationMemberRole
                                            organizationId={organizationId}
                                            member={m}
                                            canChange={viewerIsOwner}
                                            onChanged={(role) => showNewRole(m.id, role)}
                                        />
                                    )}
                                    {/* `isSelf` is computed SERVER-side. This used to
                                    compare against a `currentUserId` prop that the
                                    parent never passed, so it was always undefined
                                    and every member — including you — was offered a
                                    Remove button that clears their own tenant
                                    access. */}
                                    {m.isOwner || m.isSelf ? (
                                        // The owner is a member by construction, and
                                        // removing them would orphan every
                                        // Organization in the Tenant — so they get a
                                        // label rather than a button, same as you.
                                        <span className="text-xs text-text-secondary dark:text-text-secondary-dark">
                                            {m.isOwner ? t('owner') : t('you')}
                                        </span>
                                    ) : (
                                        <button
                                            type="button"
                                            disabled={pending}
                                            onClick={() =>
                                                startTransition(async () => {
                                                    try {
                                                        await removeOrgMemberAction(
                                                            organizationId,
                                                            m.userId,
                                                        );
                                                        toast.success(t('memberRemoved'));
                                                    } catch {
                                                        toast.error(t('errors.removeFailed'));
                                                    }
                                                    refresh();
                                                })
                                            }
                                            className="text-xs underline disabled:opacity-50"
                                        >
                                            {t('remove')}
                                        </button>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {pendingInvites.length > 0 ? (
                <div>
                    <h4 className="text-sm font-medium mb-2">{t('pendingHeading')}</h4>
                    <ul className="divide-y divide-border" data-testid="org-pending-list">
                        {pendingInvites.map((i) => (
                            <li key={i.id} className="flex items-center justify-between py-2">
                                <span className="text-sm">{i.email}</span>
                                <button
                                    type="button"
                                    disabled={pending}
                                    onClick={() =>
                                        startTransition(async () => {
                                            try {
                                                await revokeOrgInvitationAction(
                                                    organizationId,
                                                    i.id,
                                                );
                                                toast.success(t('invitationRevoked'));
                                            } catch {
                                                toast.error(t('errors.revokeFailed'));
                                            }
                                            refresh();
                                        })
                                    }
                                    className="text-xs underline disabled:opacity-50"
                                >
                                    {t('revoke')}
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}
        </section>
    );
}

/** Exported for the spec, which asserts every code has its own message. */
export const INVITE_ERROR_CODES: InviteErrorCode[] = [
    'invitation_already_pending',
    'user_already_a_member',
    'invalid_email',
    'organization_has_no_tenant',
    'seat_limit_reached',
    'forbidden',
    'unknown',
];
