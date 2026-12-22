import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { claimAPI, type ClaimPreview } from '@/lib/api/claim';
import { ClaimForm } from '@/components/claim/ClaimForm';
import { formatClaimExpiry } from '@/components/claim/claim-expiry';
import { DEFAULT_LOCALE } from '@/lib/constants';
import { routing } from '@/i18n/routing';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('claim');
    return { title: t('metaTitle') };
}

interface Params {
    params: Promise<{ token: string; locale?: string }>;
}

type PreviewErrorKey =
    'notFound' | 'revoked' | 'alreadyAccepted' | 'expired' | 'invalidToken' | 'loadFailed';

type LoadOutcome = { ok: true; preview: ClaimPreview } | { ok: false; error: string };

async function loadPreview(token: string): Promise<LoadOutcome> {
    try {
        const preview = await claimAPI.preview(token);
        return { ok: true, preview };
    } catch (err) {
        const message = err instanceof Error && err.message ? err.message : 'preview_failed';
        return { ok: false, error: message };
    }
}

export default async function ClaimPage({ params }: Params) {
    const { token, locale } = await params;
    const pageLocale = supportedLocaleOr(locale);
    const outcome = await loadPreview(token);
    const t = await getTranslations('claim');

    // Security: validate the upstream URL scheme before rendering it as an
    // anchor href (rejects `javascript:`/`data:`/etc.). See safeExternalUrl below.
    const safeSourceUrl = outcome.ok ? safeExternalUrl(outcome.preview.sourceUrl) : undefined;

    if (!outcome.ok) {
        return (
            <div className="min-h-screen flex items-center justify-center p-6">
                <div className="max-w-md w-full rounded-lg border border-border bg-card p-6 text-center">
                    <h1 className="text-2xl font-semibold mb-2">{t('page.unavailableTitle')}</h1>
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t(`errors.${previewErrorKey(outcome.error)}`)}
                    </p>
                </div>
            </div>
        );
    }

    const workName = outcome.preview.workName;
    let heading = t('page.inviteTitle', { workName });
    if (outcome.preview.role === 'owner-claim') {
        heading = t('page.ownerClaimTitle', { workName });
    }

    return (
        <div className="min-h-screen flex items-center justify-center p-6">
            <div className="max-w-md w-full rounded-lg border border-border bg-card p-6 space-y-4">
                <div className="text-center">
                    <h1 className="text-2xl font-semibold">{heading}</h1>
                    {outcome.preview.expectedProviderUsername ? (
                        <p className="text-sm text-text-secondary dark:text-text-secondary-dark mt-2">
                            {t.rich('page.signInAs', {
                                username: outcome.preview.expectedProviderUsername,
                                account: (chunks) => <span className="font-medium">{chunks}</span>,
                            })}
                        </p>
                    ) : (
                        <p className="text-sm text-text-secondary dark:text-text-secondary-dark mt-2">
                            {t.rich('page.roleOnAccept', {
                                role: outcome.preview.role,
                                value: (chunks) => <span className="font-medium">{chunks}</span>,
                            })}
                        </p>
                    )}
                    {safeSourceUrl ? (
                        <p className="text-xs text-text-secondary dark:text-text-secondary-dark mt-2">
                            {t.rich('page.upstream', {
                                url: safeSourceUrl,
                                link: (chunks) => (
                                    <a
                                        href={safeSourceUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="underline"
                                    >
                                        {chunks}
                                    </a>
                                ),
                            })}
                        </p>
                    ) : null}
                </div>

                <ClaimForm token={token} preview={outcome.preview} />

                <p className="text-xs text-text-secondary dark:text-text-secondary-dark text-center">
                    {t('page.expires', {
                        date: formatClaimExpiry(outcome.preview.expiresAt, pageLocale),
                    })}
                </p>
            </div>
        </div>
    );
}

// The layout already refuses an unknown locale; the expiry still never hands one to Intl,
// which throws on a malformed tag.
function supportedLocaleOr(locale: string | undefined): string {
    if (hasLocale(routing.locales, locale)) {
        return locale;
    }
    return DEFAULT_LOCALE;
}

// Security: `sourceUrl` originates from a Work DB column surfaced by the
// `/claim/preview` API and is rendered into an `<a href target="_blank">`.
// React does NOT sanitize the `href` attribute, so a `javascript:`/`data:`
// scheme would execute on click and `rel="noreferrer"` does not block it. Only
// follow validated http(s) URLs; anything else yields `undefined` and the
// anchor is omitted. Mirrors `safeExternalUrl` in claim/ClaimForm.tsx.
function safeExternalUrl(raw: string | undefined | null): string | undefined {
    if (!raw) return undefined;
    try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            return undefined;
        }
        return parsed.toString();
    } catch {
        return undefined;
    }
}

function previewErrorKey(code: string): PreviewErrorKey {
    switch (code) {
        case 'invitation_not_found':
            return 'notFound';
        case 'invitation_revoked':
            return 'revoked';
        case 'invitation_already_accepted':
            return 'alreadyAccepted';
        case 'invitation_expired':
            return 'expired';
        case 'invalid_token':
            return 'invalidToken';
        default:
            return 'loadFailed';
    }
}
