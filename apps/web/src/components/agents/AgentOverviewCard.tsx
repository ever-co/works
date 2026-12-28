'use client';

import type { ReactNode } from 'react';
import { useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';

/** The frame of one part of the Agent's overview. */
export function AgentOverviewCard({
    title,
    action,
    testId,
    children,
}: {
    title: string;
    action?: ReactNode;
    testId: string;
    children: ReactNode;
}) {
    return (
        <section
            data-testid={testId}
            className="min-w-0 rounded-xl border border-border/60 bg-card p-5 dark:border-border-dark/60 dark:bg-card-primary-dark"
        >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-text dark:text-text-dark">{title}</h2>
                {action}
            </div>
            {children}
        </section>
    );
}

/** One part could not be read: the rest of the page stays, and this part can be read again. */
export function AgentOverviewFailure({ message }: { message: string }) {
    const t = useTranslations('dashboard.agentsPage.work');
    const router = useRouter();
    const [isReloading, startReload] = useTransition();
    return (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
            <p className="text-danger">{message}</p>
            <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={isReloading}
                onClick={() => startReload(() => router.refresh())}
            >
                {t('tryAgain')}
            </Button>
        </div>
    );
}

export function AgentOverviewLoading() {
    return (
        <div
            aria-hidden
            className="h-48 animate-pulse rounded-xl border border-border/60 bg-card motion-reduce:animate-none dark:border-border-dark/60 dark:bg-card-primary-dark"
        />
    );
}
