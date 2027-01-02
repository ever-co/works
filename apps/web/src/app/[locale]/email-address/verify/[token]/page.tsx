import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ConfirmEmailAddressButton } from '@/components/settings/ConfirmEmailAddressButton';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('emailAddressVerify');
    return { title: t('metaTitle') };
}

type Params = { params: Promise<{ token: string }> };

/**
 * EW-P4-3 — `/email-address/verify/[token]`: where the confirmation link
 * mailed to a tenant email address lands (Settings → Integrations → Email
 * addresses → "Send confirmation").
 *
 * The page itself confirms NOTHING on load: mail security scanners fetch
 * links in incoming mail, and a GET that confirmed would let a scanner verify
 * an address nobody read. The visitor confirms with a click, which calls the
 * public `GET /api/email/verify/:token` through a server action.
 *
 * 🛑 In PUBLIC_ROUTES (`ROUTES.EMAIL_ADDRESS_VERIFY`): the link is usually
 * opened from the mailbox, often in another browser with no session, and the
 * proxy's auth gate would otherwise bounce it to /login and drop the token.
 * Pinned by `lib/__tests__/public-routes.unit.spec.ts`.
 */
export default async function ConfirmEmailAddressPage({ params }: Params) {
    const { token } = await params;
    const t = await getTranslations('emailAddressVerify');
    return (
        <div className="min-h-screen flex items-center justify-center p-6">
            <div
                className="max-w-md w-full rounded-lg border border-border bg-card p-6 space-y-4 text-center dark:border-border-dark dark:bg-card-primary-dark"
                data-testid="email-address-verify-card"
            >
                <h1 className="text-2xl font-semibold">{t('title')}</h1>
                <p className="text-sm text-text-secondary">{t('intro')}</p>
                <ConfirmEmailAddressButton token={token} />
            </div>
        </div>
    );
}
