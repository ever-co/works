'use client';

import { useTranslations } from 'next-intl';
import { AlertTriangle } from 'lucide-react';
import type { AgentContextLoadState, AgentContextUse } from '@/lib/api/agents';
import { cn } from '@/lib/utils/cn';

const BAR_COLORS: Record<AgentContextLoadState, string> = {
    under: 'bg-primary',
    near: 'bg-warning',
    over: 'bg-danger',
};

const TEXT_COLORS: Record<AgentContextLoadState, string> = {
    under: 'text-text-secondary dark:text-text-secondary-dark',
    near: 'text-warning',
    over: 'text-danger',
};

/**
 * How full one limit is (AW-07, FR-40 and FR-41). The one place where the three states get their
 * look: each has words and a sign as well as a color.
 */
export function LoadMeter({ label, use }: { label: string; use: AgentContextUse }) {
    const t = useTranslations('dashboard.agentsPage.instructionLoad');
    const { usedTokens, budgetTokens, skippedTokens, state } = use;
    const amount = useAmountText(use);
    const skipped = t('tokens', { count: skippedTokens });
    const width = budgetTokens === null ? 0 : fillPercent(usedTokens, budgetTokens);

    return (
        <div className="space-y-1 text-xs" data-state={state}>
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="min-w-0 break-words text-text dark:text-text-dark">{label}</span>
                <span className={cn('tabular-nums', TEXT_COLORS[state])}>{amount}</span>
            </p>
            {budgetTokens !== null ? (
                <div
                    role="meter"
                    aria-label={label}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={width}
                    aria-valuetext={amount}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary dark:bg-surface-secondary-dark"
                >
                    <div
                        className={cn('h-full rounded-full', BAR_COLORS[state])}
                        style={{ width: `${width}%` }}
                    />
                </div>
            ) : null}
            {state === 'under' ? null : (
                <p className={cn('flex items-center gap-1', TEXT_COLORS[state])}>
                    <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    {state === 'near' ? t('near') : t('over', { amount: skipped })}
                </p>
            )}
        </div>
    );
}

function useAmountText({ usedTokens, budgetTokens }: AgentContextUse): string {
    const t = useTranslations('dashboard.agentsPage.instructionLoad');
    if (budgetTokens === null) return t('tokens', { count: usedTokens });
    const percent = Math.round((usedTokens / budgetTokens) * 100);
    return t('use', { used: usedTokens, limit: budgetTokens, percent });
}

function fillPercent(used: number, limit: number): number {
    if (limit <= 0) return 0;
    const percent = Math.round((used / limit) * 100);
    return Math.min(100, percent);
}
