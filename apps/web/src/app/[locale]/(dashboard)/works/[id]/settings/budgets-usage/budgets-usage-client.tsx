'use client';

import { useMemo, useState, useTransition } from 'react';
import { Plus, Trash2, AlertCircle, Download, ChevronDown, Check } from 'lucide-react';
import {
    Combobox,
    ComboboxButton,
    ComboboxInput,
    ComboboxOption,
    ComboboxOptions,
} from '@headlessui/react';
import { toast } from 'sonner';
import { useLocale, useTranslations } from 'next-intl';
import { shownShareOfCap } from '@ever-works/contracts';
import { cn } from '@/lib/utils/cn';
import { formatMoneyCents } from '@/lib/utils/money';
import { moneyDraftText } from '@/lib/utils/typed-money';
import { useMoneyDraft } from '@/lib/hooks/use-money-draft';
import { AmountChoice } from '@/components/ui/amount-choice';
import { createBudget, updateBudget, deleteBudget } from '@/app/actions/dashboard/budgets';
import { formatPeriodMonth } from '@/lib/api/credits.shared';
import { usePluginNames } from '@/components/plugins/use-plugin-names';
import type { UsageSummary, WorkBudget, PerPluginSpend } from '@/lib/api/types-only';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { useFailedAnswerText } from '@/lib/hooks/use-failed-answer-text';
import { readableErrorMessage } from '@/lib/readable-error-message';

export interface BudgetEligiblePlugin {
    pluginId: string;
    name: string;
}

interface BudgetsUsageClientProps {
    workId: string;
    initialSummary: UsageSummary | null;
    initialBudgets: WorkBudget[];
    availablePlugins: BudgetEligiblePlugin[];
}

function dollarsToCents(input: string): number | null {
    const trimmed = input.trim();
    if (!trimmed) return null;
    const dollars = Number(trimmed);
    if (!Number.isFinite(dollars) || dollars <= 0) return null;
    return Math.round(dollars * 100);
}

export function BudgetsUsageClient({
    workId,
    initialSummary,
    initialBudgets,
    availablePlugins,
}: BudgetsUsageClientProps) {
    const t = useTranslations('dashboard.workDetail.settings.budgets');
    const tGlobal = useTranslations('dashboard.workDetail.settings.budgets.globalCap');
    const tPlugin = useTranslations('dashboard.workDetail.settings.budgets.pluginCaps');
    const tBreakdown = useTranslations('dashboard.workDetail.settings.budgets.spendByPlugin');
    const tExport = useTranslations('dashboard.workDetail.settings.budgets.export');
    const answerOf = useAnswerOf();
    const failedAnswerText = useFailedAnswerText();
    const { usageName } = usePluginNames();
    const locale = useLocale();
    const [isPending, startTransition] = useTransition();
    const [isExporting, setIsExporting] = useState(false);

    const globalBudget = useMemo(
        () => initialBudgets.find((b) => b.scope === 'global') ?? null,
        [initialBudgets],
    );
    const pluginBudgets = useMemo(
        () => initialBudgets.filter((b) => b.scope === 'plugin'),
        [initialBudgets],
    );

    const currency = globalBudget?.currency ?? initialSummary?.currency ?? 'usd';
    const totalSpendCents = initialSummary?.totalSpendCents ?? 0;
    const periodLabel = initialSummary
        ? formatPeriodMonth(initialSummary.periodStart, locale)
        : 'this period';
    // EW-602 review fix (lint): wrap perPlugin in useMemo so the
    // pluginSpendById useMemo below has stable deps. Otherwise the
    // `?? []` fallback creates a new array reference each render and
    // forces the Map rebuild on every parent re-render.
    const perPlugin: PerPluginSpend[] = useMemo(
        () => initialSummary?.perPlugin ?? [],
        [initialSummary?.perPlugin],
    );
    const pluginSpendById = useMemo(() => {
        const map = new Map<string, PerPluginSpend>();
        for (const entry of perPlugin) {
            map.set(entry.pluginId, entry);
        }
        return map;
    }, [perPlugin]);

    const runAction = (
        successKey: 'createSuccess' | 'updateSuccess' | 'deleteSuccess',
        errorKey: 'createError' | 'updateError' | 'deleteError',
        scope: 'globalCap' | 'pluginCaps',
        fn: () => Promise<{ success: boolean; error: string | null }>,
    ) => {
        const tForScope = scope === 'globalCap' ? tGlobal : tPlugin;
        startTransition(async () => {
            const result = await answerOf(fn());
            if (result.success) {
                toast.success(tForScope(successKey));
            } else {
                toast.error(result.error ?? tForScope(errorKey));
            }
        });
    };

    const downloadCsv = async () => {
        setIsExporting(true);
        try {
            // eslint-disable-next-line no-restricted-syntax -- EW-790 ok
            const response = await fetch(`/api/works/${workId}/usage/export?format=csv`, {
                method: 'GET',
                cache: 'no-store',
            });
            if (!response.ok) {
                const body: unknown = await response.json().catch(() => null);
                toast.error(
                    failedAnswerText(
                        { status: response.status, body },
                        { fallback: tExport('csvFailed'), changesNothing: true },
                    ),
                );
                return;
            }
            const blob = await response.blob();
            const filename = (() => {
                const cd = response.headers.get('content-disposition') ?? '';
                const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
                return match ? decodeURIComponent(match[1]) : `usage-${workId}.csv`;
            })();
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);
        } catch (error) {
            toast.error(readableErrorMessage(error, tExport('csvFailed')));
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <div className="space-y-8">
            <header className="flex items-start justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </h1>
                    <p className="mt-1 text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t('description')}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={downloadCsv}
                    disabled={isExporting}
                    className="inline-flex items-center gap-2 rounded-md border border-border dark:border-border-dark px-3 py-1.5 text-sm font-medium text-text dark:text-text-dark hover:bg-surface dark:hover:bg-white/6 disabled:opacity-60"
                >
                    <Download className="w-4 h-4" />
                    {isExporting ? tExport('downloadingCsv') : tExport('downloadCsv')}
                </button>
            </header>

            <section
                className={cn('rounded-md p-1 border border-card-border dark:border-border-dark')}
            >
                <div className="rounded-sm p-5 bg-card dark:bg-surface-secondary-dark border border-card-border dark:border-border-dark">
                    <div className="flex items-baseline justify-between">
                        <h2 className="text-lg font-medium text-text dark:text-text-dark">
                            {tGlobal('heading')}
                        </h2>
                        <p className="text-xs text-text-muted dark:text-text-muted-dark">
                            {t('periodLabel', {
                                period: periodLabel,
                                spent: formatMoneyCents(totalSpendCents, currency, locale),
                            })}
                        </p>
                    </div>

                    <GlobalCapForm
                        workId={workId}
                        currency={currency}
                        existing={globalBudget}
                        spendCents={totalSpendCents}
                        disabled={isPending}
                        onCreate={(data) =>
                            runAction('createSuccess', 'createError', 'globalCap', () =>
                                createBudget(workId, data),
                            )
                        }
                        onUpdate={(budgetId, patch) =>
                            runAction('updateSuccess', 'updateError', 'globalCap', () =>
                                updateBudget(workId, budgetId, patch),
                            )
                        }
                        onDelete={(budgetId) =>
                            runAction('deleteSuccess', 'deleteError', 'globalCap', () =>
                                deleteBudget(workId, budgetId),
                            )
                        }
                    />
                </div>
            </section>

            <section
                className={cn('rounded-md p-1 border border-card-border dark:border-border-dark')}
            >
                <div className="rounded-sm p-5 bg-card dark:bg-surface-secondary-dark border border-card-border dark:border-border-dark space-y-4">
                    <div className="flex items-baseline justify-between">
                        <h2 className="text-lg font-medium text-text dark:text-text-dark">
                            {tPlugin('heading')}
                        </h2>
                        <p className="text-xs text-text-muted dark:text-text-muted-dark">
                            {tPlugin('subheading')}
                        </p>
                    </div>

                    {pluginBudgets.length === 0 ? (
                        <p className="text-sm text-text-muted dark:text-text-muted-dark">
                            {tPlugin('empty')}
                        </p>
                    ) : (
                        <ul className="divide-y divide-card-border dark:divide-border-dark">
                            {pluginBudgets.map((budget) => {
                                const spend =
                                    pluginSpendById.get(budget.pluginId ?? '')?.costCents ?? 0;
                                return (
                                    <PluginBudgetRow
                                        key={budget.id}
                                        budget={budget}
                                        currency={currency}
                                        spendCents={spend}
                                        disabled={isPending}
                                        onUpdate={(budgetId, patch) =>
                                            runAction(
                                                'updateSuccess',
                                                'updateError',
                                                'pluginCaps',
                                                () => updateBudget(workId, budgetId, patch),
                                            )
                                        }
                                        onDelete={(budgetId) =>
                                            runAction(
                                                'deleteSuccess',
                                                'deleteError',
                                                'pluginCaps',
                                                () => deleteBudget(workId, budgetId),
                                            )
                                        }
                                    />
                                );
                            })}
                        </ul>
                    )}

                    <PluginBudgetForm
                        workId={workId}
                        currency={currency}
                        existingPluginIds={new Set(pluginBudgets.map((b) => b.pluginId ?? ''))}
                        availablePlugins={availablePlugins}
                        disabled={isPending}
                        onCreate={(data) =>
                            runAction('createSuccess', 'createError', 'pluginCaps', () =>
                                createBudget(workId, data),
                            )
                        }
                    />
                </div>
            </section>

            <section
                className={cn('rounded-md p-1 border border-card-border dark:border-border-dark')}
            >
                <div className="rounded-sm p-5 bg-card dark:bg-surface-secondary-dark border border-card-border dark:border-border-dark">
                    <h2 className="text-lg font-medium text-text dark:text-text-dark">
                        {tBreakdown('heading')}
                    </h2>
                    <p className="text-xs text-text-muted dark:text-text-muted-dark mb-4">
                        {tBreakdown('subheading', { period: periodLabel })}
                    </p>

                    {perPlugin.length === 0 ? (
                        <p className="text-sm text-text-muted dark:text-text-muted-dark">
                            {tBreakdown('empty')}
                        </p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="text-start text-xs uppercase tracking-wide text-text-muted dark:text-text-muted-dark">
                                        <th className="pb-2">{tBreakdown('columnPlugin')}</th>
                                        <th className="pb-2">{tBreakdown('columnCapability')}</th>
                                        <th className="pb-2 text-end">
                                            {tBreakdown('columnUnits')}
                                        </th>
                                        <th className="pb-2 text-end">
                                            {tBreakdown('columnCost')}
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-card-border dark:divide-border-dark">
                                    {perPlugin.map((row) => (
                                        <tr key={`${row.capability}:${row.pluginId}`}>
                                            <td className="py-2 text-text dark:text-text-dark">
                                                {row.pluginId}
                                            </td>
                                            <td className="py-2 text-text-muted dark:text-text-muted-dark uppercase text-xs">
                                                {usageName(row.capability)}
                                            </td>
                                            <td className="py-2 text-end text-text dark:text-text-dark">
                                                {row.units.toLocaleString(locale)}
                                            </td>
                                            <td className="py-2 text-end text-text dark:text-text-dark">
                                                {formatMoneyCents(row.costCents, currency, locale)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </section>
        </div>
    );
}

interface GlobalCapFormProps {
    workId: string;
    currency: string;
    existing: WorkBudget | null;
    spendCents: number;
    disabled: boolean;
    onCreate: (data: { scope: 'global'; monthlyCapCents: number; allowOverage: boolean }) => void;
    onUpdate: (
        budgetId: string,
        patch: { monthlyCapCents?: number; allowOverage?: boolean },
    ) => void;
    onDelete: (budgetId: string) => void;
}

function GlobalCapForm({
    workId: _workId,
    currency,
    existing,
    spendCents,
    disabled,
    onCreate,
    onUpdate,
    onDelete,
}: GlobalCapFormProps) {
    const tGlobal = useTranslations('dashboard.workDetail.settings.budgets.globalCap');
    const locale = useLocale();
    const cap = useMoneyDraft(dollarsToCents, {
        currency,
        initialCents: existing?.monthlyCapCents ?? null,
    });
    const [allowOverage, setAllowOverage] = useState(existing?.allowOverage ?? false);
    const [error, setError] = useState<string | null>(null);

    let percent = 0;
    if (existing) {
        percent = shownShareOfCap(spendCents, existing.monthlyCapCents);
    }
    // Derive isOver from raw cents — `percent` is rounded, so 99.6%
    // would flip the bar red one tick before the cap is actually hit.
    const isOver = existing != null && spendCents >= existing.monthlyCapCents;

    const save = (cents: number) => {
        if (existing) {
            const patch: { monthlyCapCents?: number; allowOverage?: boolean } = {};
            if (cents !== existing.monthlyCapCents) patch.monthlyCapCents = cents;
            if (allowOverage !== existing.allowOverage) patch.allowOverage = allowOverage;
            if (Object.keys(patch).length === 0) return;
            onUpdate(existing.id, patch);
        } else {
            onCreate({ scope: 'global', monthlyCapCents: cents, allowOverage });
        }
    };

    const handleSave = () => {
        setError(null);
        const typed = cap.readDraft();
        if (typed.kind === 'unclear') return;
        if (typed.kind !== 'amount') {
            setError(tGlobal('errorPositive'));
            return;
        }
        save(typed.cents);
    };

    const chooseAmount = (cents: number) => {
        cap.changeCents(cents);
        save(cents);
    };

    return (
        <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col text-xs text-text-muted dark:text-text-muted-dark">
                    {tGlobal('capLabel', { currency: currency.toUpperCase() })}
                    <input
                        {...cap.field}
                        disabled={disabled}
                        placeholder={moneyDraftText(5000, locale)}
                        className="mt-1 w-32 rounded-md border border-card-border dark:border-border-dark bg-input dark:bg-surface-secondary-dark px-2 py-1.5 text-sm rtl:text-right text-text dark:text-text-dark"
                    />
                </label>

                <label className="flex items-center gap-2 text-sm text-text dark:text-text-dark mb-1.5">
                    <input
                        type="checkbox"
                        checked={allowOverage}
                        onChange={(e) => setAllowOverage(e.target.checked)}
                        disabled={disabled}
                    />
                    {tGlobal('allowOverageLabel')}
                </label>

                <button
                    type="button"
                    onClick={handleSave}
                    disabled={disabled}
                    className="ms-auto inline-flex items-center gap-1 rounded-md bg-button-primary dark:bg-button-primary-dark text-button-primary-foreground dark:text-button-primary-foreground-dark px-3 py-1.5 text-sm font-medium disabled:opacity-60"
                >
                    {existing ? tGlobal('saveButton') : tGlobal('createButton')}
                </button>

                {existing && (
                    <button
                        type="button"
                        onClick={() => onDelete(existing.id)}
                        disabled={disabled}
                        className="inline-flex items-center gap-1 rounded-md border border-red-500/40 text-red-500 px-3 py-1.5 text-sm font-medium hover:bg-red-500/10 disabled:opacity-60"
                    >
                        <Trash2 className="w-4 h-4" /> {tGlobal('removeButton')}
                    </button>
                )}
            </div>

            <AmountChoice
                choices={cap.choices}
                currency={currency}
                disabled={disabled}
                onChoose={chooseAmount}
            />

            {existing && (
                <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                        <span className="text-text-muted dark:text-text-muted-dark">
                            {tGlobal('rowSpend', {
                                spent: formatMoneyCents(spendCents, currency, locale),
                                cap: formatMoneyCents(existing.monthlyCapCents, currency, locale),
                                percent,
                            })}
                            {existing.allowOverage ? tGlobal('overageSuffix') : ''}
                        </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-surface dark:bg-white/6 overflow-hidden">
                        <div
                            className={cn(
                                'h-full rounded-full transition-all',
                                isOver
                                    ? 'bg-red-500'
                                    : 'bg-button-primary dark:bg-button-primary-dark',
                            )}
                            style={{ width: `${Math.min(100, percent)}%` }}
                        />
                    </div>
                </div>
            )}

            {error && (
                <p className="flex items-center gap-1 text-xs text-red-500">
                    <AlertCircle className="w-3.5 h-3.5" /> {error}
                </p>
            )}
        </div>
    );
}

interface PluginBudgetRowProps {
    budget: WorkBudget;
    currency: string;
    spendCents: number;
    disabled: boolean;
    onUpdate: (
        budgetId: string,
        patch: { monthlyCapCents?: number; allowOverage?: boolean },
    ) => void;
    onDelete: (budgetId: string) => void;
}

function PluginBudgetRow({
    budget,
    currency,
    spendCents,
    disabled,
    onUpdate,
    onDelete,
}: PluginBudgetRowProps) {
    const tPlugin = useTranslations('dashboard.workDetail.settings.budgets.pluginCaps');
    const locale = useLocale();
    const cap = useMoneyDraft(dollarsToCents, {
        currency,
        initialCents: budget.monthlyCapCents,
    });
    const [allowOverage, setAllowOverage] = useState(budget.allowOverage);
    const [error, setError] = useState<string | null>(null);

    const percent = shownShareOfCap(spendCents, budget.monthlyCapCents);

    const save = (cents: number) => {
        const patch: { monthlyCapCents?: number; allowOverage?: boolean } = {};
        if (cents !== budget.monthlyCapCents) patch.monthlyCapCents = cents;
        if (allowOverage !== budget.allowOverage) patch.allowOverage = allowOverage;
        if (Object.keys(patch).length === 0) return;
        onUpdate(budget.id, patch);
    };

    const handleSave = () => {
        setError(null);
        const typed = cap.readDraft();
        if (typed.kind === 'unclear') return;
        if (typed.kind !== 'amount') {
            setError(tPlugin('errorPositive'));
            return;
        }
        save(typed.cents);
    };

    const chooseAmount = (cents: number) => {
        cap.changeCents(cents);
        save(cents);
    };

    return (
        <li className="py-3 flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-48">
                <p dir="auto" className="text-sm text-text dark:text-text-dark truncate">
                    {budget.pluginId}
                </p>
                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                    {tPlugin('rowSpend', {
                        spent: formatMoneyCents(spendCents, currency, locale),
                        cap: formatMoneyCents(budget.monthlyCapCents, currency, locale),
                        percent,
                    })}
                    {budget.allowOverage ? tPlugin('overageSuffix') : ''}
                </p>
            </div>

            <input
                {...cap.field}
                disabled={disabled}
                className="w-28 rounded-md border border-card-border dark:border-border-dark bg-input dark:bg-surface-secondary-dark px-2 py-1.5 text-sm rtl:text-right text-text dark:text-text-dark"
            />

            <label className="flex items-center gap-2 text-xs text-text dark:text-text-dark">
                <input
                    type="checkbox"
                    checked={allowOverage}
                    onChange={(e) => setAllowOverage(e.target.checked)}
                    disabled={disabled}
                />
                {tPlugin('allowOverageLabel')}
            </label>

            <div className="flex items-center gap-3">
                <button
                    type="button"
                    onClick={handleSave}
                    disabled={disabled}
                    className="rounded-md bg-button-primary dark:bg-button-primary-dark text-button-primary-foreground dark:text-button-primary-foreground-dark px-3 py-1.5 text-sm font-medium disabled:opacity-60"
                >
                    {tPlugin('saveButton')}
                </button>
                <button
                    type="button"
                    onClick={() => onDelete(budget.id)}
                    disabled={disabled}
                    className="rounded-md border border-red-500/40 text-red-500 px-2 py-1.5 hover:bg-red-500/10 disabled:opacity-60"
                    aria-label={tPlugin('deleteAria')}
                >
                    <Trash2 className="w-4 h-4" />
                </button>
            </div>

            <div className="basis-full empty:hidden">
                <AmountChoice
                    choices={cap.choices}
                    currency={currency}
                    disabled={disabled}
                    onChoose={chooseAmount}
                />
            </div>

            {error && (
                <p className="basis-full flex items-center gap-1 text-xs text-red-500">
                    <AlertCircle className="w-3.5 h-3.5" /> {error}
                </p>
            )}
        </li>
    );
}

interface PluginBudgetFormProps {
    workId: string;
    currency: string;
    existingPluginIds: Set<string>;
    availablePlugins: BudgetEligiblePlugin[];
    disabled: boolean;
    onCreate: (data: {
        scope: 'plugin';
        pluginId: string;
        monthlyCapCents: number;
        allowOverage: boolean;
    }) => void;
}

function PluginBudgetForm({
    workId: _workId,
    currency,
    existingPluginIds,
    availablePlugins,
    disabled,
    onCreate,
}: PluginBudgetFormProps) {
    const tPlugin = useTranslations('dashboard.workDetail.settings.budgets.pluginCaps');
    const locale = useLocale();
    const [pluginId, setPluginId] = useState('');
    const [pluginQuery, setPluginQuery] = useState('');
    const cap = useMoneyDraft(dollarsToCents, { currency });
    const [allowOverage, setAllowOverage] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const selectablePlugins = useMemo(
        () => availablePlugins.filter((p) => !existingPluginIds.has(p.pluginId)),
        [availablePlugins, existingPluginIds],
    );
    const noPluginsAvailable = selectablePlugins.length === 0;
    const selectedPlugin = useMemo(
        () => selectablePlugins.find((p) => p.pluginId === pluginId) ?? null,
        [selectablePlugins, pluginId],
    );
    const filteredPlugins = useMemo(() => {
        const q = pluginQuery.trim().toLowerCase();
        if (!q) return selectablePlugins;
        return selectablePlugins.filter(
            (p) => p.name.toLowerCase().includes(q) || p.pluginId.toLowerCase().includes(q),
        );
    }, [selectablePlugins, pluginQuery]);

    // A non-empty pluginQuery means the user typed after the last
    // selection event (Combobox onChange resets it to ''). Reject
    // so a typed-but-not-picked query can't submit the prior pick.
    const isPluginMissing = !pluginId || pluginQuery !== '';

    const add = (cents: number) => {
        onCreate({
            scope: 'plugin',
            pluginId,
            monthlyCapCents: cents,
            allowOverage,
        });
        setPluginId('');
        setPluginQuery('');
        cap.changeDraft('');
        setAllowOverage(false);
    };

    const handleAdd = () => {
        setError(null);
        if (isPluginMissing) {
            setError(tPlugin('errorPluginRequired'));
            return;
        }
        const typed = cap.readDraft();
        if (typed.kind === 'unclear') return;
        if (typed.kind !== 'amount') {
            setError(tPlugin('errorPositive'));
            return;
        }
        add(typed.cents);
    };

    const chooseAmount = (cents: number) => {
        setError(null);
        cap.changeCents(cents);
        if (isPluginMissing) {
            setError(tPlugin('errorPluginRequired'));
            return;
        }
        add(cents);
    };

    return (
        <div className="border-t border-card-border dark:border-border-dark pt-4 space-y-2">
            <p className="text-xs font-medium text-text-muted dark:text-text-muted-dark uppercase tracking-wide">
                {tPlugin('addHeading')}
            </p>
            {noPluginsAvailable ? (
                <p className="text-sm text-text-muted dark:text-text-muted-dark">
                    {availablePlugins.length === 0
                        ? tPlugin('noEligiblePlugins')
                        : tPlugin('allPluginsCapped')}
                </p>
            ) : (
                <div className="flex flex-wrap items-end gap-3">
                    <div className="flex flex-col text-xs text-text-muted dark:text-text-muted-dark">
                        <label htmlFor="plugin-cap-combobox" className="mb-1">
                            {tPlugin('pluginIdLabel')}
                        </label>
                        <Combobox
                            value={selectedPlugin}
                            onChange={(p: BudgetEligiblePlugin | null) => {
                                setPluginId(p?.pluginId ?? '');
                                setPluginQuery('');
                            }}
                            disabled={disabled}
                        >
                            <div className="relative w-56">
                                <div
                                    className={cn(
                                        'flex min-h-9 items-center gap-2 rounded-md border px-2 py-1.5',
                                        'border-card-border dark:border-border-dark',
                                        'bg-input dark:bg-surface-secondary-dark',
                                        'focus-within:border-primary dark:focus-within:border-primary-dark',
                                        'focus-within:ring-2 focus-within:ring-primary/15',
                                        disabled && 'opacity-60',
                                    )}
                                >
                                    <ComboboxInput
                                        id="plugin-cap-combobox"
                                        className={cn(
                                            'min-w-0 flex-1 bg-transparent text-sm outline-none',
                                            'text-text dark:text-text-dark',
                                            'placeholder:text-text-muted dark:placeholder:text-text-muted-dark',
                                        )}
                                        displayValue={(p: BudgetEligiblePlugin | null) =>
                                            p ? `${p.name} (${p.pluginId})` : ''
                                        }
                                        onChange={(e) => {
                                            // Track the typed query, but don't clear pluginId
                                            // here — flipping the Combobox value to null causes
                                            // Headless UI to resync the input via displayValue
                                            // and wipe the user's typed text. We invalidate a
                                            // stale selection at submit time instead (handleAdd
                                            // rejects when pluginQuery is non-empty).
                                            setPluginQuery(e.target.value);
                                        }}
                                        placeholder={tPlugin('pluginSelectPlaceholder')}
                                    />
                                    <ComboboxButton
                                        className={cn(
                                            'flex h-6 w-6 shrink-0 items-center justify-center rounded-sm',
                                            'text-text-muted dark:text-text-muted-dark',
                                            'hover:bg-surface-hover dark:hover:bg-surface-hover-dark',
                                        )}
                                        aria-label={tPlugin('pluginSelectPlaceholder')}
                                    >
                                        <ChevronDown className="h-4 w-4" />
                                    </ComboboxButton>
                                </div>
                                <ComboboxOptions
                                    className={cn(
                                        'absolute start-0 top-full z-50 mt-1 w-full overflow-hidden rounded-lg border shadow-lg',
                                        'border-border dark:border-border-dark',
                                        'bg-surface dark:bg-surface-dark',
                                        'max-h-60 p-1',
                                        'empty:invisible',
                                    )}
                                >
                                    <div className="max-h-58 overflow-y-auto">
                                        {filteredPlugins.length === 0 ? (
                                            <div className="px-3 py-2 text-sm text-text-muted dark:text-text-muted-dark">
                                                {tPlugin('noMatchingPlugins')}
                                            </div>
                                        ) : (
                                            filteredPlugins.map((p) => (
                                                <ComboboxOption
                                                    key={p.pluginId}
                                                    value={p}
                                                    className={({ focus }) =>
                                                        cn(
                                                            'flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-2 text-sm',
                                                            'text-text dark:text-text-dark',
                                                            focus &&
                                                                'bg-surface-hover dark:bg-surface-hover-dark',
                                                        )
                                                    }
                                                >
                                                    {({ selected }) => (
                                                        <>
                                                            <div className="min-w-0 flex-1">
                                                                <div
                                                                    dir="auto"
                                                                    className="truncate font-medium"
                                                                >
                                                                    {p.name}
                                                                </div>
                                                                <div
                                                                    dir="auto"
                                                                    className="truncate text-xs text-text-muted dark:text-text-muted-dark"
                                                                >
                                                                    {p.pluginId}
                                                                </div>
                                                            </div>
                                                            {selected && (
                                                                <Check className="h-4 w-4 shrink-0 text-primary dark:text-primary-dark" />
                                                            )}
                                                        </>
                                                    )}
                                                </ComboboxOption>
                                            ))
                                        )}
                                    </div>
                                </ComboboxOptions>
                            </div>
                        </Combobox>
                    </div>
                    <label className="flex flex-col text-xs text-text-muted dark:text-text-muted-dark">
                        {tPlugin('capLabel', { currency: currency.toUpperCase() })}
                        <input
                            {...cap.field}
                            disabled={disabled}
                            placeholder={moneyDraftText(2000, locale)}
                            className="mt-1 w-32 rounded-md border border-card-border dark:border-border-dark bg-input dark:bg-surface-secondary-dark px-2 py-1.5 text-sm rtl:text-right text-text dark:text-text-dark"
                        />
                    </label>
                    <label className="flex items-center gap-2 text-sm text-text dark:text-text-dark mb-1.5">
                        <input
                            type="checkbox"
                            checked={allowOverage}
                            onChange={(e) => setAllowOverage(e.target.checked)}
                            disabled={disabled}
                        />
                        {tPlugin('allowOverageLabel')}
                    </label>
                    <button
                        type="button"
                        onClick={handleAdd}
                        disabled={disabled}
                        className="ms-auto inline-flex items-center gap-1 rounded-md bg-button-primary dark:bg-button-primary-dark text-button-primary-foreground dark:text-button-primary-foreground-dark px-3 py-1.5 text-sm font-medium disabled:opacity-60"
                    >
                        <Plus className="w-4 h-4" /> {tPlugin('addButton')}
                    </button>
                </div>
            )}
            <AmountChoice
                choices={cap.choices}
                currency={currency}
                disabled={disabled}
                onChoose={chooseAmount}
            />
            {error && (
                <p className="flex items-center gap-1 text-xs text-red-500">
                    <AlertCircle className="w-3.5 h-3.5" /> {error}
                </p>
            )}
        </div>
    );
}
