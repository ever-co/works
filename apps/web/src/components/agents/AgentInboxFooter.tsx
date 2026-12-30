'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

interface Props {
    shown: number;
    total: number;
    isFirstLoad: boolean;
    isLoadingOlder: boolean;
    hasFailed: boolean;
    olderFailed: boolean;
    onLoadOlder: () => void;
    onRetry: () => void;
}

/** Below the messages: how many of them are shown, and the way to the older ones. */
export function AgentInboxFooter({
    shown,
    total,
    isFirstLoad,
    isLoadingOlder,
    hasFailed,
    olderFailed,
    onLoadOlder,
    onRetry,
}: Props) {
    const t = useTranslations('dashboard.agentsPage.agentInbox');
    const hasOlder = shown > 0 && total > shown;

    if (isFirstLoad) {
        return (
            <p role="status" className="text-center text-sm text-muted-foreground">
                {t('list.loading')}
            </p>
        );
    }

    if (hasFailed) {
        return (
            <div className="flex flex-col items-center gap-3">
                <p role="alert" className="text-center text-sm">
                    {t('list.failed')}
                </p>
                <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
                    {t('list.retry')}
                </Button>
            </div>
        );
    }

    return (
        <div className="flex flex-col items-center gap-3">
            {shown > 0 && (
                <p aria-live="polite" className="text-xs text-muted-foreground">
                    {t('list.shown', { shown, total })}
                </p>
            )}
            {olderFailed && (
                <p role="alert" className="text-center text-sm">
                    {t('list.failed')}
                </p>
            )}
            {hasOlder && (
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={isLoadingOlder}
                    onClick={onLoadOlder}
                >
                    {t('list.older')}
                </Button>
            )}
        </div>
    );
}
