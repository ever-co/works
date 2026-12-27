'use client';

import { useTranslations } from 'next-intl';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

const SKELETON_ROWS = ['one', 'two', 'three', 'four'];

interface BreakdownPanelProps {
    testId: string;
    title: string;
    hasData: boolean;
    loading: boolean;
    failed: boolean;
    /** What could not be read, in words. */
    errorText: string;
    /** The rows are there, only the longer list could not be read. */
    partialErrorText?: string;
    onRetry: () => void;
    children: React.ReactNode;
}

function LoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
    const t = useTranslations('dashboard.settings.breakdown');
    return (
        <div
            role="alert"
            className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm text-text dark:text-text-dark"
        >
            <AlertCircle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <span className="min-w-0 flex-1">{text}</span>
            <Button variant="secondary" size="sm" onClick={onRetry}>
                {t('error.retry')}
            </Button>
        </div>
    );
}

function Skeleton({ label }: { label: string }) {
    return (
        <div role="status" className="space-y-3 py-2">
            <span className="sr-only">{label}</span>
            {SKELETON_ROWS.map((row) => (
                <div
                    key={row}
                    className="h-5 animate-pulse rounded bg-surface-hover motion-reduce:animate-none dark:bg-surface-hover-dark"
                />
            ))}
        </div>
    );
}

/** The frame of one panel: its title, and what stands in for rows that are not there. */
export function BreakdownPanel({
    testId,
    title,
    hasData,
    loading,
    failed,
    errorText,
    partialErrorText,
    onRetry,
    children,
}: BreakdownPanelProps) {
    const t = useTranslations('dashboard.settings.breakdown');
    const failureText = hasData ? (partialErrorText ?? errorText) : errorText;

    return (
        <section
            data-testid={testId}
            aria-label={title}
            aria-busy={loading}
            className="min-w-0 space-y-3 rounded-lg border border-border p-5 dark:border-border-dark"
        >
            <h3 className="text-sm font-semibold text-text dark:text-text-dark">{title}</h3>
            {failed && <LoadError text={failureText} onRetry={onRetry} />}
            {loading && !hasData && <Skeleton label={t('loading')} />}
            {hasData && children}
        </section>
    );
}
