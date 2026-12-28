'use client';

import { useTransition } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import { nextShownRows, SHOWN_ROWS_PARAM } from '@/lib/shown-rows';

interface ShowMoreRowsProps {
    of: 'tasks' | 'agents';
    loaded: number;
    total: number;
    /** How many rows one click adds. */
    step: number;
}

/**
 * The end of a list that the page did not load whole: how much of it is on the
 * page, and the way to the rest. The number lives in the address, so the longer
 * list is still there after a row was changed and the page was read again.
 * Render it only while rows are missing.
 */
export function ShowMoreRows({ of, loaded, total, step }: ShowMoreRowsProps) {
    const t = useTranslations('dashboard.shownRows');
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const [isLoading, startLoading] = useTransition();
    const next = nextShownRows(searchParams?.get(SHOWN_ROWS_PARAM), step);

    const showMore = () => {
        const params = new URLSearchParams(searchParams?.toString() ?? '');
        params.set(SHOWN_ROWS_PARAM, String(next));
        startLoading(() => {
            router.replace(`${pathname}?${params.toString()}`, { scroll: false });
        });
    };

    return (
        <div
            className="flex flex-col items-center gap-2 pt-4 text-center"
            data-testid="show-more-rows"
        >
            <p className="text-xs text-text-muted dark:text-text-muted-dark" aria-live="polite">
                {t(of, { shown: loaded, total })}
            </p>
            {next !== null && (
                <Button
                    variant="secondary"
                    size="sm"
                    loading={isLoading}
                    disabled={isLoading}
                    onClick={showMore}
                >
                    {t('showMore')}
                </Button>
            )}
        </div>
    );
}
