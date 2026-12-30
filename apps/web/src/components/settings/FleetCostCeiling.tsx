'use client';

import { useEffect, useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { CircleDollarSign } from 'lucide-react';
import { FLEET_MAX_DAILY_COST_CEILING_CENTS } from '@ever-works/contracts';
import { AmountChoice } from '@/components/ui/amount-choice';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { FleetCostCeilingView } from '@/lib/api/fleet';
import { getFleetCostCeilingAction, setFleetCostCeilingAction } from '@/app/actions/settings/fleet';
import { centsToUsdInput, formatCeilingCents, usdInputToCents } from './fleet-cost-ceiling.shared';
import { useMoneyDraft } from '@/lib/hooks/use-money-draft';
import { isolateLeftToRight } from '@/lib/utils/bidi';
import { formatMoneyCents, WHOLE_AMOUNT } from '@/lib/utils/money';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';

/**
 * Fleet cost accounting (EW-777) — the account's FLEET-WIDE daily
 * model-spend ceiling.
 *
 * Shows the ceiling in force and where it came from (the owner's value,
 * the deployment default, or none), today's spend across every node (UTC
 * day), and the day the ceiling last drained the fleet. The editor takes
 * dollars and sends whole cents; an empty field clears the owner's value
 * back to the deployment default.
 *
 * The copy is explicit about two things a user would otherwise learn the
 * hard way: the ceiling is DAILY (drained nodes stay disabled for the rest
 * of the UTC day, and after midnight UTC the ones the ceiling alone
 * disabled return to service by themselves — a node a person disabled
 * stays disabled), and the figure it counts is the CLI's own estimate,
 * billed to the seat each node is logged in as, never to platform credits.
 */
export function FleetCostCeiling() {
    const t = useTranslations('dashboard.settings.fleet.costCeiling');
    const answerOf = useAnswerOf();
    const locale = useLocale();
    const [view, setView] = useState<FleetCostCeilingView | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const { draft, changeDraft, readDraft, choices } = useMoneyDraft(usdInputToCents);
    const [isPending, startTransition] = useTransition();

    useEffect(() => {
        startTransition(async () => {
            const result = await answerOf(getFleetCostCeilingAction(), { canRepeat: true });
            if (result.success) {
                setView(result.data);
                changeDraft(centsToUsdInput(result.data.dailyCeilingCents, locale));
                setLoadError(null);
            } else {
                setLoadError(result.error);
            }
        });
    }, [answerOf, changeDraft, locale]);

    const submit = (cents: number | null) => {
        startTransition(async () => {
            const result = await answerOf(setFleetCostCeilingAction(cents), { canRepeat: true });
            if (result.success) {
                setView(result.data);
                changeDraft(centsToUsdInput(result.data.dailyCeilingCents, locale));
                toast.success(cents === null ? t('cleared') : t('saved'));
            } else {
                toast.error(result.error);
            }
        });
    };

    const handleSave = () => {
        const typed = readDraft();
        if (typed.kind === 'invalid') toast.error(t('invalid'));
        if (typed.kind === 'empty') submit(null);
        if (typed.kind === 'amount') submit(typed.cents);
    };

    const handleChoice = (cents: number) => {
        changeDraft(centsToUsdInput(cents, locale));
        submit(cents);
    };

    const effective = view ? formatCeilingCents(view.effectiveDailyCeilingCents, locale) : null;
    const sourceLabel = view
        ? view.source === 'owner'
            ? t('sourceOwner')
            : view.source === 'default'
              ? t('sourceDefault')
              : t('sourceNone')
        : null;

    return (
        <div className="space-y-3" data-testid="fleet-cost-ceiling-section">
            <div className="flex items-center gap-2">
                <CircleDollarSign className="w-4 h-4 text-text-muted dark:text-text-muted-dark" />
                <h3 className="text-sm font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h3>
            </div>
            <p className="text-xs text-text-muted dark:text-text-muted-dark max-w-2xl">
                {t('description')}
            </p>

            {loadError ? (
                <p className="text-sm text-warning" data-testid="fleet-cost-ceiling-error">
                    {loadError}
                </p>
            ) : null}

            {view ? (
                <dl
                    className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm max-w-2xl"
                    data-testid="fleet-cost-ceiling-summary"
                >
                    <div>
                        <dt className="text-text-muted dark:text-text-muted-dark text-xs">
                            {t('effectiveLabel')}
                        </dt>
                        <dd
                            className="text-text dark:text-text-dark"
                            data-testid="fleet-cost-ceiling-effective"
                        >
                            {effective ?? t('noCeiling')}
                            <span className="block text-xs text-text-muted dark:text-text-muted-dark">
                                {sourceLabel}
                            </span>
                        </dd>
                    </div>
                    <div>
                        <dt className="text-text-muted dark:text-text-muted-dark text-xs">
                            {t('todaySpend', { day: isolateLeftToRight(view.day) })}
                        </dt>
                        <dd
                            className="text-text dark:text-text-dark"
                            data-testid="fleet-cost-ceiling-today"
                        >
                            {formatCeilingCents(view.todaySpendCents, locale) ??
                                formatCeilingCents(0, locale)}
                        </dd>
                    </div>
                    <div>
                        <dt className="text-text-muted dark:text-text-muted-dark text-xs">
                            {t('trippedOn')}
                        </dt>
                        <dd className="text-text dark:text-text-dark">{view.trippedOn ?? '-'}</dd>
                    </div>
                </dl>
            ) : loadError ? null : (
                <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('loading')}</p>
            )}

            <div className="max-w-md space-y-1.5">
                <label
                    className="block text-sm font-medium text-text dark:text-text-dark"
                    htmlFor="fleet-cost-ceiling-input"
                >
                    {t('inputLabel')}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-[1_1_18rem]">
                        <Input
                            id="fleet-cost-ceiling-input"
                            inputMode="decimal"
                            value={draft}
                            onChange={(event) => changeDraft(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                    event.preventDefault();
                                    handleSave();
                                }
                            }}
                            placeholder={t('inputPlaceholder')}
                            disabled={isPending || !view}
                            data-testid="fleet-cost-ceiling-input"
                        />
                    </div>
                    <Button
                        onClick={handleSave}
                        loading={isPending}
                        disabled={!view}
                        data-testid="fleet-cost-ceiling-save"
                    >
                        {t('save')}
                    </Button>
                    <Button
                        variant="secondary"
                        onClick={() => submit(null)}
                        disabled={isPending || !view || view.dailyCeilingCents === null}
                        data-testid="fleet-cost-ceiling-clear"
                    >
                        {t('clear')}
                    </Button>
                </div>
                <AmountChoice
                    choices={choices}
                    currency="usd"
                    disabled={isPending}
                    onChoose={handleChoice}
                />
                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                    {t('hint', {
                        max: formatMoneyCents(
                            FLEET_MAX_DAILY_COST_CEILING_CENTS,
                            'usd',
                            locale,
                            WHOLE_AMOUNT,
                        ),
                    })}
                </p>
            </div>
        </div>
    );
}
