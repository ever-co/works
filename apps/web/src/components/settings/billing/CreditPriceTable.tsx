'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Search } from 'lucide-react';
import type { CreditPriceEntry } from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import { callTextOf, groupPrices, unitTextOf } from './credit-price-groups';

function usePriceTexts() {
    const t = useTranslations('dashboard.settings.creditPriceList');

    const callName = (key: string): string => {
        const text = callTextOf(key);
        return text ? t(text) : key;
    };
    const unitName = (unit: string): string => {
        const text = unitTextOf(unit);
        return text ? t(text) : unit;
    };
    return { t, callName, unitName };
}

/** A fixed price, or what the provider charges when the call has none. */
function EntryPrice({ entry }: { entry: CreditPriceEntry }) {
    const { t, unitName } = usePriceTexts();
    const hasFixedPrice = entry.basis === 'per-unit' && entry.credits !== null;

    if (!hasFixedPrice) {
        return <span>{t('providerCost')}</span>;
    }
    return (
        <span>
            <span className="font-medium text-text dark:text-text-dark">
                {t('credits', { count: entry.credits ?? 0 })}
            </span>{' '}
            {unitName(entry.unit)}
        </span>
    );
}

/** What each kind of call costs, by group, with a search over the names. */
export function CreditPriceTable({ entries }: { entries: readonly CreditPriceEntry[] }) {
    const { t, callName } = usePriceTexts();
    const locale = useLocale();
    const [query, setQuery] = useState('');
    const groups = useMemo(() => groupPrices(entries), [entries]);

    const wanted = query.trim().toLocaleLowerCase(locale);
    const shownGroups = groups
        .map((group) => {
            const groupName = t(`groups.${group.name}`);
            const matches = (entry: CreditPriceEntry) => {
                const searched = [groupName, callName(entry.key), entry.key];
                return searched.some((text) => text.toLocaleLowerCase(locale).includes(wanted));
            };
            return { ...group, groupName, entries: group.entries.filter(matches) };
        })
        .filter((group) => group.entries.length > 0);

    return (
        <div className="space-y-4">
            <div className="relative max-w-md">
                <Search
                    className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
                    aria-hidden="true"
                />
                <input
                    type="search"
                    data-testid="price-list-search"
                    aria-label={t('searchLabel')}
                    placeholder={t('searchLabel')}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    className="w-full rounded-lg border border-border bg-white py-2 ps-9 pe-3 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 dark:border-border-dark dark:bg-surface-dark dark:text-text-dark"
                />
            </div>

            {shownGroups.length === 0 ? (
                <div
                    className="flex flex-wrap items-center gap-3"
                    data-testid="price-list-no-match"
                    role="status"
                >
                    <p className="text-sm text-text-muted dark:text-text-muted-dark">
                        {t('noMatch', { query: query.trim() })}
                    </p>
                    <Button variant="secondary" className="text-xs" onClick={() => setQuery('')}>
                        {t('clearSearch')}
                    </Button>
                </div>
            ) : (
                shownGroups.map((group) => (
                    <section key={group.name} data-testid={`price-list-group-${group.name}`}>
                        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary dark:text-text-secondary-dark">
                            {group.groupName}
                        </h4>
                        <ul className="mt-1 divide-y divide-border/60 dark:divide-border-dark/60">
                            {group.entries.map((entry) => (
                                <li
                                    key={entry.key}
                                    data-testid="price-list-row"
                                    className="flex flex-col gap-0.5 py-2 text-sm sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                                >
                                    <span
                                        dir="auto"
                                        className="min-w-0 break-words text-text dark:text-text-dark"
                                    >
                                        {callName(entry.key)}
                                    </span>
                                    <span className="text-text-muted dark:text-text-muted-dark sm:text-end">
                                        <EntryPrice entry={entry} />
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </section>
                ))
            )}
        </div>
    );
}
