'use client';

import { useLayoutEffect } from 'react';
import { useTranslations } from 'next-intl';
import { APP_NAME } from '@/lib/constants';
import { applyStoredTheme } from '@/lib/hooks/use-theme';

/** What every link that does not open a view shows, whatever the reason. */
export function SharedViewNotActive() {
    const t = useTranslations('share.notActive');
    // The page of a dead link is drawn in the browser, where the theme script of the layout does not run.
    useLayoutEffect(applyStoredTheme, []);

    return (
        <main className="flex min-h-screen flex-col items-center justify-center gap-10 bg-background dark:bg-background-dark px-4 text-center">
            <div className="max-w-md space-y-3">
                <h1 className="text-2xl font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h1>
                <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                    {t('body')}
                </p>
            </div>
            <p className="text-xs text-text-muted dark:text-text-secondary-dark">{APP_NAME}</p>
        </main>
    );
}
