'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import {
    acceptOrgInviteAction,
    rememberOrgInviteAndGetAuthHref,
    type AcceptOrgInviteState,
} from '@/app/actions/org-invite';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { isLostAnswer } from '@/lib/lost-answer';
import type { OrgInviteError } from '@/lib/api/org-invite';

interface OrgInviteFormProps {
    token: string;
    organizationName: string;
    invitedEmailMasked: string;
}

/**
 * The accept control on the invitation landing page.
 *
 * Offers three routes at once — accept, sign in, create an account — because
 * the person holding this link may be in any of those states and the page
 * cannot tell which from the server (it is public, so there may be no
 * session). Trying to accept is the cheapest way to find out: the API answers
 * definitively, and the failure code says which of the other two to take.
 *
 * Both auth links first stash the invitation in `redirect_url`, so the detour
 * through registration returns here rather than dumping a brand-new user on
 * the dashboard with their invitation silently spent.
 */
export function OrgInviteForm({ token, organizationName, invitedEmailMasked }: OrgInviteFormProps) {
    const t = useTranslations('orgInvite');
    const router = useRouter();
    const answerOf = useAnswerOf();
    const [pending, startTransition] = useTransition();
    const [state, setState] = useState<AcceptOrgInviteState | null>(null);
    const [noAnswerText, setNoAnswerText] = useState<string | null>(null);

    const handleAccept = () => {
        startTransition(async () => {
            const answer = await answerOf(acceptOrgInviteAction(token), { canRepeat: true });
            if (isLostAnswer(answer)) {
                setNoAnswerText(answer.error);
                return;
            }
            setNoAnswerText(null);
            setState(answer);
        });
    };

    const goToAuth = (destination: 'login' | 'register') => {
        startTransition(async () => {
            const href = await answerOf(rememberOrgInviteAndGetAuthHref(token, destination), {
                canRepeat: true,
            });
            if (isLostAnswer(href)) {
                setNoAnswerText(href.error);
                return;
            }
            router.push(href);
        });
    };

    if (state?.status === 'joined' || state?.status === 'already_member') {
        return (
            <div
                className="rounded-md border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 p-4 space-y-3 text-sm"
                data-testid="org-invite-success"
            >
                <p className="font-medium">
                    {state.status === 'joined'
                        ? t('form.joined', { organizationName })
                        : t('form.alreadyMember', { organizationName })}
                </p>
                <Button size="sm" onClick={() => router.push('/dashboard')}>
                    {t('form.goToDashboard')}
                </Button>
            </div>
        );
    }

    const failure = state?.status === 'error' ? failureKey(state.error) : null;
    let problem = noAnswerText;
    if (!problem && failure) problem = t(`failures.${failure}`, { email: invitedEmailMasked });

    return (
        <div className="space-y-3">
            {problem ? (
                <div
                    className="rounded-md border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950 p-3 text-sm"
                    data-testid="org-invite-accept-error"
                >
                    {problem}
                </div>
            ) : null}

            <Button
                onClick={handleAccept}
                disabled={pending}
                loading={pending}
                className="w-full"
                data-testid="org-invite-accept"
            >
                {t('form.accept')}
            </Button>

            <div className="flex items-center gap-2 text-sm">
                <button
                    type="button"
                    onClick={() => goToAuth('login')}
                    disabled={pending}
                    className="underline disabled:opacity-50"
                    data-testid="org-invite-signin"
                >
                    {t('form.signIn')}
                </button>
                <span className="text-text-secondary dark:text-text-secondary-dark">
                    {t('form.or')}
                </span>
                <button
                    type="button"
                    onClick={() => goToAuth('register')}
                    disabled={pending}
                    className="underline disabled:opacity-50"
                    data-testid="org-invite-register"
                >
                    {t('form.createAccount')}
                </button>
            </div>
        </div>
    );
}

type FailureKey =
    | 'emailMismatch'
    | 'otherOrganization'
    | 'noEmail'
    | 'expired'
    | 'revoked'
    | 'alreadyAccepted'
    | 'notFound'
    | 'other';

/**
 * Each failure gets its own next action. Collapsing these into one message is
 * what makes an invitation flow feel broken: "wrong account" and "expired"
 * need opposite responses, and only one of them is worth emailing anyone about.
 */
const FAILURES: Readonly<Partial<Record<OrgInviteError, FailureKey>>> = {
    invitation_email_mismatch: 'emailMismatch',
    user_already_in_another_tenant: 'otherOrganization',
    account_has_no_email: 'noEmail',
    invitation_expired: 'expired',
    invitation_revoked: 'revoked',
    invitation_already_accepted: 'alreadyAccepted',
    invitation_not_found: 'notFound',
};

function failureKey(error: OrgInviteError): FailureKey {
    // The most common cause of an unclassified failure here is simply
    // not being signed in, so `other` points at the two buttons below.
    return FAILURES[error] ?? 'other';
}
