'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

interface OlderChatsProps {
    isLoading: boolean;
    hasFailed: boolean;
    disabled?: boolean;
    onShow: () => void;
}

const BUTTON =
    'inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-text hover:bg-surface-secondary disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/15 dark:text-text-dark dark:hover:bg-white/5';

/** The end of a list of chats that has older ones on the server. */
export function OlderChats({ isLoading, hasFailed, disabled = false, onShow }: OlderChatsProps) {
    const t = useTranslations('dashboard.aiChat.olderChats');
    const tList = useTranslations('dashboard.aiChat.conversations');

    return (
        <div className="flex flex-col items-center gap-2 px-4 py-3 text-center">
            {hasFailed && (
                <p role="alert" className="text-xs text-text dark:text-text-dark">
                    {t('failed')}
                </p>
            )}
            <button
                type="button"
                onClick={onShow}
                disabled={isLoading || disabled}
                data-testid="chats-show-older"
                className={BUTTON}
            >
                {isLoading && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                {hasFailed ? tList('tryAgain') : t('show')}
            </button>
        </div>
    );
}

/** In place of a list of chats that could not be read, never an empty one. */
export function ChatsNotLoaded({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations('dashboard.aiChat.conversations');

    return (
        <div role="alert" className="px-4 py-6 text-center text-xs">
            <p className="text-text dark:text-text-dark">{t('loadError')}</p>
            <button
                type="button"
                onClick={onRetry}
                className="mt-2 rounded-md border border-border px-2.5 py-1 font-medium hover:bg-surface-secondary dark:border-white/15 dark:hover:bg-white/5"
            >
                {t('tryAgain')}
            </button>
        </div>
    );
}
