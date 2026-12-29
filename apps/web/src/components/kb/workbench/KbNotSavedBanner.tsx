'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import type { ServerErrorKind } from '@/lib/kb/use-autosave-status';
import { cn } from '@/lib/utils/cn';

interface NoticeBannerProps {
    testId: string;
    message: string;
    actionLabel?: string;
    onAction?: () => void;
    /** A second choice beside the action (the conflict banner's "Keep my version"). */
    secondaryActionLabel?: string;
    onSecondaryAction?: () => void;
    children?: React.ReactNode;
}

const ACTION_CLASS = cn(
    'rounded-md border border-amber-500/40 bg-white/40 px-2 py-1',
    'text-amber-900 hover:bg-white/60',
    'dark:bg-amber-500/10 dark:text-amber-100 dark:hover:bg-amber-500/20',
);

export function NoticeBanner({
    testId,
    message,
    actionLabel,
    onAction,
    secondaryActionLabel,
    onSecondaryAction,
    children,
}: NoticeBannerProps) {
    return (
        <div
            data-testid={testId}
            role="status"
            className={cn(
                'mx-4 mt-1 flex flex-wrap items-center gap-3 rounded-md border px-3 py-2 text-xs',
                'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200',
            )}
        >
            <span className="min-w-48 flex-1">{message}</span>
            {children}
            {actionLabel && onAction ? (
                <button
                    type="button"
                    onClick={onAction}
                    data-testid={`${testId}-action`}
                    className={ACTION_CLASS}
                >
                    {actionLabel}
                </button>
            ) : null}
            {secondaryActionLabel && onSecondaryAction ? (
                <button
                    type="button"
                    onClick={onSecondaryAction}
                    data-testid={`${testId}-secondary`}
                    className={cn(
                        'rounded-md border border-amber-500/40 px-2 py-1',
                        'text-amber-900 hover:bg-white/60',
                        'dark:text-amber-100 dark:hover:bg-amber-500/20',
                    )}
                >
                    {secondaryActionLabel}
                </button>
            ) : null}
        </div>
    );
}

const TEXT_BY_KIND = {
    pathTaken: 'message',
    generic: 'message',
    forbidden: 'forbidden',
    signedOut: 'signedOut',
} as const;

/** Any refusal without a banner of its own: the text is still in the editor, and what helps now. */
export function KbNotSavedBanner({
    kind,
    onRetry,
}: {
    kind: ServerErrorKind | null;
    onRetry: () => void;
}) {
    const t = useTranslations('dashboard.workDetail.kb.workbench.notSaved');
    if (kind === null || kind === 'conflict' || kind === 'locked') return null;
    return (
        <NoticeBanner
            testId="kb-workbench-not-saved-banner"
            message={t(TEXT_BY_KIND[kind])}
            actionLabel={t('retry')}
            onAction={onRetry}
        >
            {kind === 'signedOut' ? (
                // In a new tab: this one holds the text.
                <Link
                    href={ROUTES.AUTH_LOGIN}
                    target="_blank"
                    rel="noopener"
                    data-testid="kb-workbench-not-saved-sign-in"
                    className={ACTION_CLASS}
                >
                    {t('signIn')}
                </Link>
            ) : null}
        </NoticeBanner>
    );
}
