'use client';

import { useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AlertTriangle, Lock, RefreshCw, Wallet } from 'lucide-react';
import { shownShareOfCap } from '@ever-works/contracts';
import { getAgentBudgetAction } from '@/app/actions/agents';
import { Button } from '@/components/ui/button';
import type { AgentBudgetSnapshot } from '@/lib/api/agents';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import { cn } from '@/lib/utils/cn';
import { AgentBudgetCapForm } from './AgentBudgetCapForm';
import { formatMoneyCents } from '@/lib/utils/money';

interface Props {
    agentId: string;
    /** Null when the budget could not be read (not the owner, API down). */
    initial: AgentBudgetSnapshot | null;
    /** True when the read was refused because the viewer does not own the Agent: no retry then. */
    ownerOnly?: boolean;
}

/** The API counts a budget in whole UTC days, weeks and months. */
const PERIOD_DATE: Intl.DateTimeFormatOptions = { ...SHORT_DATE, timeZone: 'UTC' };

/** A failed read gives null, so the card never shows a spend or a cap it could not read. */
async function readBudget(agentId: string): Promise<AgentBudgetSnapshot | null> {
    try {
        return await getAgentBudgetAction(agentId);
    } catch {
        return null;
    }
}

function formatShare(percent: number, locale: string): string {
    return new Intl.NumberFormat(locale, {
        style: 'percent',
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
    }).format(percent / 100);
}

function BudgetHeading() {
    const t = useTranslations('dashboard.agentsPage.budgets');

    return <h2 className="text-sm font-medium text-text dark:text-text-dark">{t('title')}</h2>;
}

interface ReadErrorProps {
    pending: boolean;
    onRetry: () => void;
}

function BudgetReadError({ pending, onRetry }: ReadErrorProps) {
    const t = useTranslations('dashboard.agentsPage.budgets');

    return (
        <section
            role="alert"
            className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5 flex items-start gap-3"
        >
            <div className="shrink-0 w-9 h-9 rounded-lg bg-danger/10 border border-danger/20 flex items-center justify-center">
                <AlertTriangle className="w-4 h-4 text-danger" />
            </div>
            <div className="flex-1 space-y-3">
                <p className="text-sm text-text dark:text-text-dark">{t('readError.title')}</p>
                <Button
                    variant="secondary"
                    size="sm"
                    onClick={onRetry}
                    disabled={pending}
                    className="gap-1.5"
                >
                    <RefreshCw className={cn('w-3.5 h-3.5', pending && 'animate-spin')} />
                    {t('readError.retry')}
                </Button>
            </div>
        </section>
    );
}

function BudgetOwnerOnly() {
    const t = useTranslations('dashboard.agentsPage.budgets');

    return (
        <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5 flex items-center gap-3">
            <div className="shrink-0 w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center">
                <Lock className="w-4 h-4 text-primary" />
            </div>
            <p className="text-sm text-text-muted dark:text-text-muted-dark">
                {t('readError.ownerOnly')}
            </p>
        </section>
    );
}

interface UnreadBudgetProps extends ReadErrorProps {
    ownerOnly: boolean;
}

function UnreadBudget({ ownerOnly, pending, onRetry }: UnreadBudgetProps) {
    return (
        <div className="p-6 max-w-screen-2xl mx-auto space-y-4">
            <header className="flex items-center justify-between">
                <BudgetHeading />
            </header>
            {ownerOnly && <BudgetOwnerOnly />}
            {!ownerOnly && <BudgetReadError pending={pending} onRetry={onRetry} />}
        </div>
    );
}

export function AgentBudgetsClient({ agentId, initial, ownerOnly = false }: Props) {
    const t = useTranslations('dashboard.agentsPage.budgets');
    const locale = useLocale();
    const [snapshot, setSnapshot] = useState(initial);
    const dateTimeText = useDateTimeText();
    const [pending, startTransition] = useTransition();

    const refresh = () => {
        startTransition(() => {
            void (async () => {
                const next = await readBudget(agentId);
                setSnapshot(next);
            })();
        });
    };

    if (snapshot === null) {
        return <UnreadBudget ownerOnly={ownerOnly} pending={pending} onRetry={refresh} />;
    }

    let percent: number | null = null;
    if (snapshot.capCents && snapshot.capCents > 0) {
        percent = shownShareOfCap(snapshot.currentSpendCents, snapshot.capCents, 1);
    }
    const periodStart = dateTimeText(snapshot.periodStart, PERIOD_DATE);
    const periodEnd = dateTimeText(snapshot.periodEnd, PERIOD_DATE);

    return (
        <div className="p-6 max-w-screen-2xl mx-auto space-y-4">
            <header className="flex items-center justify-between">
                <BudgetHeading />
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={refresh}
                    disabled={pending}
                    className="gap-1.5"
                >
                    <RefreshCw className={cn('w-3.5 h-3.5', pending && 'animate-spin')} />
                    {t('refresh')}
                </Button>
            </header>
            <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5 space-y-4">
                <div className="flex items-start gap-3">
                    <div className="shrink-0 w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center">
                        <Wallet className="w-4 h-4 text-primary" />
                    </div>
                    <div className="flex-1">
                        <div className="text-xs text-text-muted dark:text-text-muted-dark">
                            {t('spentThisPeriod')}
                        </div>
                        <div className="text-2xl font-semibold text-text dark:text-text-dark mt-0.5">
                            {formatMoneyCents(
                                snapshot.currentSpendCents,
                                snapshot.currency,
                                locale,
                            )}
                        </div>
                        {snapshot.capCents != null ? (
                            <div className="text-xs text-text-muted dark:text-text-muted-dark">
                                {t('capOf', {
                                    cap: formatMoneyCents(
                                        snapshot.capCents,
                                        snapshot.currency,
                                        locale,
                                    ),
                                })}
                            </div>
                        ) : (
                            <div className="text-xs text-text-muted dark:text-text-muted-dark">
                                {t('noCap')}
                            </div>
                        )}
                    </div>
                </div>

                {percent != null && (
                    <div>
                        <div className="h-2 rounded-full bg-border/40 dark:bg-border-dark/40 overflow-hidden">
                            <div
                                className={cn(
                                    'h-full transition-[width]',
                                    percent < 80
                                        ? 'bg-primary'
                                        : percent < 100
                                          ? 'bg-amber-500'
                                          : 'bg-danger',
                                )}
                                style={{ width: `${Math.min(100, percent)}%` }}
                            />
                        </div>
                        <div className="mt-1 text-[11px] text-text-muted dark:text-text-muted-dark">
                            {t('percentUsed', { percent: formatShare(percent, locale) })}
                        </div>
                    </div>
                )}

                <div className="text-[11px] text-text-muted dark:text-text-muted-dark">
                    {t('window', { start: periodStart, end: periodEnd })}
                </div>

                {/* Keyed on the cap so a refreshed or saved value resets the field. */}
                <AgentBudgetCapForm
                    key={String(snapshot.capCents)}
                    agentId={agentId}
                    snapshot={snapshot}
                    onSaved={setSnapshot}
                />
            </section>
        </div>
    );
}
