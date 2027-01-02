'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { AlertTriangle } from 'lucide-react';
import type { ModelProviderView } from '@ever-works/contracts';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { MODEL_ACCOUNTS_ANCHOR, addModelAccountHref } from './model-accounts.shared';

interface ModelKeyNoticeProps {
    /** The AI provider of the chosen model. Empty when none is chosen. */
    providerPluginId: string;
    providers: readonly ModelProviderView[];
    /** Whether the reader may add or change the workspace's keys. */
    canManage: boolean;
    /** For a form that would lose what was typed when the page is left. */
    opensInNewTab?: boolean;
}

/** Says that a chosen model can't answer, because its AI provider has no key that works. */
export function ModelKeyNotice({
    providerPluginId,
    providers,
    canManage,
    opensInNewTab = false,
}: ModelKeyNoticeProps) {
    const t = useTranslations('dashboard.settings.modelDefaults.keyNotice');
    const provider = providers.find((one) => one.providerPluginId === providerPluginId);
    if (provider?.isUsable !== false) return null;

    const hasAccounts = provider.accountCount > 0;
    const text = hasAccounts ? 'notWorking' : 'missing';

    return (
        <p
            role="status"
            className="flex items-start gap-2 text-sm text-warning"
            data-testid="model-key-notice"
        >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0">
                {t(text, { provider: provider.providerName })}{' '}
                {canManage && !hasAccounts && (
                    <KeyLink
                        href={addModelAccountHref(provider.providerPluginId)}
                        opensInNewTab={opensInNewTab}
                    >
                        {t('add')}
                    </KeyLink>
                )}
                {canManage && hasAccounts && (
                    <KeyLink
                        href={`${ROUTES.DASHBOARD_SETTINGS_MODELS}#${MODEL_ACCOUNTS_ANCHOR}`}
                        opensInNewTab={opensInNewTab}
                    >
                        {t('open')}
                    </KeyLink>
                )}
            </span>
        </p>
    );
}

interface KeyLinkProps {
    href: string;
    opensInNewTab: boolean;
    children: ReactNode;
}

function KeyLink({ href, opensInNewTab, children }: KeyLinkProps) {
    const t = useTranslations('dashboard.about');
    return (
        <Link
            href={href}
            target={opensInNewTab ? '_blank' : undefined}
            className="font-medium underline underline-offset-2"
        >
            {children}
            {opensInNewTab && (
                <>
                    {' '}
                    <span className="sr-only">{t('opensInNewTab')}</span>
                </>
            )}
        </Link>
    );
}
