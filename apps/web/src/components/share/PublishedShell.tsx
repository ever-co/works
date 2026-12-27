'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Eye } from 'lucide-react';
import { APP_NAME } from '@/lib/constants';

interface PublishedShellProps {
    /** Empty until the first board has arrived. */
    workspaceName: string;
    /** Above the page: what the owner is told while looking at a preview. */
    banner?: ReactNode;
    /** Beside "Read-only view" at the foot of the page: how fresh the board is. */
    status?: ReactNode;
    children: ReactNode;
}

/** The frame of a published view. It has no menu and no sign-in: a visitor came to read one page. */
export function PublishedShell({ workspaceName, banner, status, children }: PublishedShellProps) {
    const t = useTranslations('share');

    return (
        <div className="flex min-h-screen flex-col bg-background dark:bg-background-dark text-text dark:text-text-dark">
            {banner}
            <header className="border-b border-border dark:border-border-dark">
                <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-4 sm:px-6">
                    <h1 dir="auto" className="min-w-0 break-words text-lg font-semibold">
                        {workspaceName || APP_NAME}
                    </h1>
                    <p className="inline-flex shrink-0 items-center gap-1.5 text-xs text-text-secondary dark:text-text-secondary-dark">
                        <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                        {t('readOnly')}
                    </p>
                </div>
            </header>

            <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">{children}</main>

            <footer className="border-t border-border dark:border-border-dark">
                <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4 text-xs text-text-secondary dark:text-text-secondary-dark sm:px-6">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">{status}</div>
                    <p>{APP_NAME}</p>
                </div>
            </footer>
        </div>
    );
}
