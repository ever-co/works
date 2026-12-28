import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import {
    classifyOrgInviteError,
    orgInviteAPI,
    type OrgInviteError,
    type OrgInvitePreview,
} from '@/lib/api/org-invite';
import { formatClaimExpiry } from '@/components/claim/claim-expiry';
import { OrgInviteForm } from '@/components/org-invite/OrgInviteForm';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('orgInvite');
    return { title: t('metaTitle') };
}

type Params = { params: Promise<{ token: string }> };

type LoadOutcome = { ok: true; preview: OrgInvitePreview } | { ok: false; error: OrgInviteError };

/**
 * `/org-invite/[token]` — where an invited person lands, straight from an
 * email, usually with no account at all.
 *
 * Modelled on the sibling `/claim/[token]` page. Two things differ, both
 * because this route serves outsiders rather than existing users:
 *
 *  - It renders the REASON a link failed instead of a generic error. A
 *    visitor with no account cannot debug anything; "this invitation expired"
 *    and "this link was cancelled" lead to completely different next actions,
 *    and only one of them is "ask for a new one".
 *  - The address shown is the API's MASKED form. The page is public to
 *    anyone holding the token, so it must not turn a forwarded link into an
 *    address disclosure — but it still has to say which account to sign in
 *    as, because the token is email-bound.
 *
 * 🛑 This route is in PUBLIC_ROUTES. Without that, proxy.ts bounces the
 * request to /login and CLEARS the auth cookie, destroying the invitation
 * silently. Pinned by `lib/__tests__/public-routes.unit.spec.ts`.
 */
async function loadPreview(token: string): Promise<LoadOutcome> {
    try {
        return { ok: true, preview: await orgInviteAPI.preview(token) };
    } catch (err) {
        return { ok: false, error: classifyOrgInviteError(err) };
    }
}

type UnavailableReason = 'expired' | 'revoked' | 'alreadyAccepted' | 'notFound' | 'other';

/** Every failure a visitor can actually land on, by the text that explains it. */
const UNAVAILABLE_REASONS: Readonly<Partial<Record<OrgInviteError, UnavailableReason>>> = {
    invitation_expired: 'expired',
    invitation_revoked: 'revoked',
    invitation_already_accepted: 'alreadyAccepted',
    invitation_not_found: 'notFound',
};

export default async function OrgInvitePage({ params }: Params) {
    const { token } = await params;
    const outcome = await loadPreview(token);
    const t = await getTranslations('orgInvite');

    if (!outcome.ok) {
        const reason = UNAVAILABLE_REASONS[outcome.error] ?? 'other';
        return (
            <div className="min-h-screen flex items-center justify-center p-6">
                <div
                    className="max-w-md w-full rounded-lg border border-border bg-card p-6 text-center"
                    data-testid="org-invite-error"
                >
                    <h1 className="text-2xl font-semibold mb-2">
                        {t(`unavailable.${reason}.title`)}
                    </h1>
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t(`unavailable.${reason}.body`)}
                    </p>
                </div>
            </div>
        );
    }

    const { preview } = outcome;
    const locale = await getLocale();

    return (
        <div className="min-h-screen flex items-center justify-center p-6">
            <div
                className="max-w-md w-full rounded-lg border border-border bg-card p-6 space-y-4"
                data-testid="org-invite-card"
            >
                <div className="text-center space-y-2">
                    <h1 className="text-2xl font-semibold">
                        {t('page.title', { organizationName: preview.organizationName })}
                    </h1>
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t.rich('page.sentTo', {
                            email: preview.invitedEmailMasked,
                            address: (chunks) => <span className="font-medium">{chunks}</span>,
                        })}
                    </p>
                </div>

                <OrgInviteForm
                    token={token}
                    organizationName={preview.organizationName}
                    invitedEmailMasked={preview.invitedEmailMasked}
                />

                <p className="text-xs text-text-secondary dark:text-text-secondary-dark text-center">
                    {t('page.expires', { date: formatClaimExpiry(preview.expiresAt, locale) })}
                </p>
            </div>
        </div>
    );
}
