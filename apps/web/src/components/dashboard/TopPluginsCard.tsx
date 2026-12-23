'use client';

import { cn } from '@/lib/utils/cn';
import { TrendingUp } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { formatMoneyCents } from '@/lib/utils/money';
import { usePluginNames } from '@/components/plugins/use-plugin-names';
import type { PerPluginSpend } from '@/lib/api/types-only';

interface TopPluginsCardProps {
    perPlugin: PerPluginSpend[];
    currency: string;
}

function capabilityBadge(capability: PerPluginSpend['capability']): string {
    switch (capability) {
        case 'ai':
            return 'bg-violet-500/15 text-violet-500';
        case 'search':
            return 'bg-blue-500/15 text-blue-500';
        case 'screenshot':
            return 'bg-amber-500/15 text-amber-500';
        case 'extractor':
            return 'bg-emerald-500/15 text-emerald-500';
    }
}

export function TopPluginsCard({ perPlugin, currency }: TopPluginsCardProps) {
    const t = useTranslations('dashboard.budgets');
    const { usageName } = usePluginNames();
    const locale = useLocale();
    const top = perPlugin.slice(0, 5);

    return (
        <div
            className={cn(
                'relative rounded-md p-1 overflow-hidden h-full flex flex-col',
                'border border-card-border dark:border-border-dark',
            )}
        >
            <div
                className={cn(
                    'rounded-sm p-5 overflow-hidden flex-1',
                    'bg-card dark:bg-surface-secondary-dark',
                    'border border-card-border dark:border-border-dark',
                )}
            >
                <div className="flex items-center space-x-2">
                    <div className="rounded-md w-8 h-8 flex items-center justify-center bg-surface dark:bg-white/6">
                        <TrendingUp className="w-4.5 h-4.5 text-violet-500" strokeWidth={1.3} />
                    </div>
                    <p className="text-sm text-text-muted dark:text-text-muted-dark">
                        {t('topPluginsTitle')}
                    </p>
                </div>

                {top.length === 0 ? (
                    <p className="mt-4 text-xs text-text-muted dark:text-text-muted-dark">
                        {t('topPluginsEmpty')}
                    </p>
                ) : (
                    <ul className="mt-3 space-y-2">
                        {top.map((p) => (
                            <li
                                key={`${p.capability}:${p.pluginId}`}
                                className="flex items-center justify-between text-sm"
                            >
                                <div className="flex flex-1 items-center space-x-2 min-w-0">
                                    <span
                                        className={cn(
                                            'inline-block max-w-[60%] shrink-0 truncate px-1.5 py-0.5 rounded text-[10px] uppercase font-medium tracking-wide',
                                            capabilityBadge(p.capability),
                                        )}
                                        title={usageName(p.capability)}
                                    >
                                        {usageName(p.capability)}
                                    </span>
                                    <span
                                        dir="auto"
                                        className="truncate text-text dark:text-text-dark"
                                    >
                                        {p.pluginId}
                                    </span>
                                </div>
                                <span className="text-text-muted dark:text-text-muted-dark whitespace-nowrap">
                                    {formatMoneyCents(p.costCents, currency, locale)}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}
