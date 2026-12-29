'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

/** Stands above the chat of a Task while earlier messages are not shown yet. */
export function TaskChatEarlier({
    count,
    isLoading,
    hasFailed,
    onLoad,
}: {
    count: number;
    isLoading: boolean;
    hasFailed: boolean;
    onLoad: () => void;
}) {
    const t = useTranslations('dashboard.tasksPage');
    if (count === 0) return null;
    return (
        <div className="mb-4 flex flex-wrap items-center justify-center gap-2">
            {hasFailed && (
                <p role="alert" className="text-xs text-danger">
                    {t('chatThread.earlierFailed')}
                </p>
            )}
            <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={isLoading}
                data-testid="task-chat-earlier"
                onClick={onLoad}
            >
                {hasFailed ? t('board.errorRetry') : t('chatThread.showEarlier', { count })}
            </Button>
        </div>
    );
}
