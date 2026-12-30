'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Plus, RefreshCw, Trash2, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { deleteComposioTrigger, listComposioTriggers } from '@/app/actions/plugins';
import type { ComposioTrigger } from '@/lib/api/plugins-capabilities/composio-triggers';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { useDateTimeText } from '@/components/ui/show-datetime';
import { AddComposioTriggerDialog } from './AddComposioTriggerDialog';

/** The place on the page of the plugin where an account is connected. */
export const COMPOSIO_CONNECTIONS_ID = 'composio-connections';

interface ComposioTriggersPanelProps {
    /** Where the API can be reached from outside. */
    apiBaseUrl?: string;
    /** Without the secret every delivery is refused. */
    hasWebhookSecret?: boolean;
}

function WebhookNotice({ apiBaseUrl }: { apiBaseUrl: string }) {
    const t = useTranslations('dashboard.plugins.composio.triggers');
    return (
        <div className="px-6 py-3 space-y-1 text-sm text-warning border-b border-border dark:border-border-dark">
            <p>{t('webhookSecretMissing')}</p>
            <code dir="ltr" className="block break-all font-mono text-xs">
                {`${apiBaseUrl}/api/plugins/composio/webhook`}
            </code>
        </div>
    );
}

/**
 * The caller's Composio triggers on the page of the plugin. Each row is one event of a connected
 * account, such as a new e-mail, that arrives in Activity.
 */
export function ComposioTriggersPanel({
    apiBaseUrl,
    hasWebhookSecret = true,
}: ComposioTriggersPanelProps) {
    const t = useTranslations('dashboard.plugins.composio.triggers');
    const answerOf = useAnswerOf();
    const [items, setItems] = useState<ComposioTrigger[]>([]);
    const dateTimeText = useDateTimeText();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [isAdding, setIsAdding] = useState(false);

    const refresh = useCallback(async () => {
        setLoading(true);
        setError(null);
        const result = await answerOf(listComposioTriggers(), { canRepeat: true });
        if (result.success && result.data) setItems(result.data);
        else if (!result.success) setError(result.error ?? t('loadFailed'));
        setLoading(false);
    }, [answerOf, t]);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    const handleDelete = useCallback(
        async (id: string) => {
            setDeletingId(id);
            try {
                const result = await answerOf(deleteComposioTrigger(id));
                if (!result.success) {
                    setError(result.error ?? t('deleteFailed'));
                    return;
                }
                setItems((prev) => prev.filter((trigger) => trigger.id !== id));
            } finally {
                setDeletingId(null);
            }
        },
        [answerOf, t],
    );

    const showAdded = (trigger: ComposioTrigger) => {
        setItems((prev) => [trigger, ...prev]);
        setIsAdding(false);
        toast.success(t('added'));
    };

    const goToConnections = () => {
        setIsAdding(false);
        // The page scrolls again once the dialog is gone.
        requestAnimationFrame(() => {
            document.getElementById(COMPOSIO_CONNECTIONS_ID)?.scrollIntoView();
        });
    };

    if (loading) {
        return (
            <div className="rounded-lg border border-border dark:border-border-dark p-6 bg-surface dark:bg-surface-dark flex items-center gap-2 text-sm text-text-muted dark:text-text-muted-dark">
                <Loader2 className="w-4 h-4 animate-spin" />
                {t('loading')}
            </div>
        );
    }

    return (
        <div className="rounded-lg border border-border dark:border-border-dark bg-surface dark:bg-surface-dark">
            <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 border-b border-border dark:border-border-dark">
                <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-text-muted dark:text-text-muted-dark" />
                    <h2 className="text-sm font-medium text-text dark:text-text-dark">
                        {t('title')}
                    </h2>
                </div>
                <div className="flex items-center gap-2">
                    <Button size="sm" onClick={() => setIsAdding(true)}>
                        <Plus className="w-3.5 h-3.5 me-1.5" aria-hidden="true" />
                        {t('add')}
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void refresh()}
                        aria-label={t('refresh')}
                    >
                        <RefreshCw className="w-4 h-4" />
                    </Button>
                </div>
            </div>

            {isAdding && (
                <AddComposioTriggerDialog
                    existing={items}
                    onAdded={showAdded}
                    onClose={() => setIsAdding(false)}
                    onConnectAccount={goToConnections}
                />
            )}

            {!hasWebhookSecret && apiBaseUrl && <WebhookNotice apiBaseUrl={apiBaseUrl} />}

            {error && (
                <div className="px-6 py-3 text-sm text-danger border-b border-border dark:border-border-dark">
                    {error}
                </div>
            )}

            {items.length === 0 ? (
                <div className="p-6 text-sm text-text-muted dark:text-text-muted-dark">
                    {t('empty')}
                </div>
            ) : (
                <ul className="divide-y divide-border dark:divide-border-dark">
                    {items.map((trigger) => (
                        <li key={trigger.id} className="px-6 py-4 flex items-start gap-4">
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="min-w-0 break-words font-mono text-sm text-text dark:text-text-dark">
                                        {trigger.triggerSlug}
                                    </span>
                                    <span className="text-xs text-text-muted dark:text-text-muted-dark">
                                        {trigger.toolkitSlug}
                                    </span>
                                    {trigger.enabled ? (
                                        <span className="inline-flex items-center gap-1 text-xs text-success">
                                            <span className="w-1.5 h-1.5 rounded-full bg-success" />
                                            {t('enabled')}
                                        </span>
                                    ) : (
                                        <span className="text-xs text-text-muted dark:text-text-muted-dark">
                                            {t('disabled')}
                                        </span>
                                    )}
                                </div>
                                <p className="text-xs text-text-muted dark:text-text-muted-dark mt-1">
                                    {t('deliveries', {
                                        received: trigger.deliveriesReceived,
                                        rejected: trigger.deliveriesRejected,
                                    })}
                                    {trigger.lastFiredAt
                                        ? ` · ${t('lastFired', { date: dateTimeText(trigger.lastFiredAt) })}`
                                        : ''}
                                </p>
                            </div>
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => void handleDelete(trigger.id)}
                                disabled={deletingId === trigger.id}
                                loading={deletingId === trigger.id}
                                aria-label={t('delete', { name: trigger.triggerSlug })}
                                className="text-danger hover:text-danger hover:bg-danger/10"
                            >
                                <Trash2 className="w-4 h-4" />
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
