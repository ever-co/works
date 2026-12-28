'use client';

import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import type { ModelAccountView } from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import { ModelAccountRow, type ModelAccountRowAction } from './ModelAccountRow';
import {
    accountInUse,
    limitCount,
    readOnlyHint,
    type AccountLimit,
    type ProviderAccounts,
} from './model-accounts.shared';

interface ProviderAccountsSectionProps {
    group: ProviderAccounts;
    /** The limit that stops another account here, or null. */
    limit: AccountLimit | null;
    /** The accounts are kept although their provider is not installed any more. */
    isUninstalled: boolean;
    canManage: boolean;
    pending: boolean;
    onAdd: () => void;
    onRowAction: (account: ModelAccountView, action: ModelAccountRowAction) => void;
}

/** One provider with its accounts, in the order they are used. */
export function ProviderAccountsSection({
    group,
    limit,
    isUninstalled,
    canManage,
    pending,
    onAdd,
    onRowAction,
}: ProviderAccountsSectionProps) {
    const t = useTranslations('dashboard.settings.models');
    const answering = accountInUse(group.accounts);
    const acceptsAccounts = group.provider?.acceptsAccounts === true;
    const titleId = `model-provider-${group.providerPluginId}`;

    return (
        <section className="space-y-2" aria-labelledby={titleId} data-testid={titleId}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id={titleId} className="text-sm font-semibold text-text dark:text-text-dark">
                    {group.providerName}
                </h3>
                {acceptsAccounts && (
                    <Button
                        variant="ghost"
                        size="sm"
                        disabled={!canManage || limit !== null}
                        title={readOnlyHint(canManage, t('readOnly'))}
                        onClick={onAdd}
                        data-testid={`model-accounts-add-${group.providerPluginId}`}
                    >
                        <Plus className="h-3.5 w-3.5" />
                        {t('actions.add')}
                    </Button>
                )}
            </div>
            {limit !== null && (
                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                    {t(`limit.${limit}`, {
                        limit: limitCount(limit),
                        provider: group.providerName,
                    })}
                </p>
            )}
            {isUninstalled && <p className="text-xs text-warning">{t('providerMissing')}</p>}
            <ol className="divide-y divide-border/60 rounded-lg border border-border dark:divide-border-dark/60 dark:border-border-dark">
                {group.accounts.map((account, index) => (
                    <ModelAccountRow
                        key={account.id}
                        account={account}
                        isFirst={index === 0}
                        isLast={index === group.accounts.length - 1}
                        isInUse={!isUninstalled && answering?.id === account.id}
                        hasProvider={group.provider !== null}
                        disabled={!canManage || pending}
                        onAction={(action) => onRowAction(account, action)}
                    />
                ))}
            </ol>
        </section>
    );
}
