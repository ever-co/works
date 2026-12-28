'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';

interface LoadFailedNoticeProps {
    /** One sentence that names what could not be loaded. */
    text: string;
    hint?: string;
    onRetry: () => void;
    isRetrying?: boolean;
    className?: string;
}

/** Stands where something should be that could not be loaded, so it never looks like nothing is there. */
export function LoadFailedNotice({
    text,
    hint,
    onRetry,
    isRetrying = false,
    className,
}: LoadFailedNoticeProps) {
    const tErrors = useTranslations('errors.dashboard');

    return (
        <div
            role="alert"
            className={cn(
                'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-4',
                className,
            )}
        >
            <div className="min-w-0 text-sm text-red-800 dark:text-red-200">
                <p>{text}</p>
                {hint && <p className="mt-1 text-xs">{hint}</p>}
            </div>
            <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onRetry}
                loading={isRetrying}
            >
                {isRetrying && tErrors('tryingAgain')}
                {!isRetrying && tErrors('tryAgain')}
            </Button>
        </div>
    );
}
