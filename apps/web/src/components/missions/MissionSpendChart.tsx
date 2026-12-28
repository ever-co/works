'use client';

import { useLocale } from 'next-intl';
import {
    Bar,
    BarChart,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
    type MinPointSize,
} from 'recharts';
import { formatMoneyCents, WHOLE_AMOUNT } from '@/lib/utils/money';

export interface SpendMonth {
    /** `YYYY-MM`. */
    month: string;
    shortName: string;
    fullName: string;
    spendCents: number;
}

interface MissionSpendChartProps {
    months: readonly SpendMonth[];
    capCents: number | null;
    currency: string;
    spendLabel: string;
}

/** Below this the amounts beside the bars need their cents: three marks up to $1 would all read $0. */
const WHOLE_AMOUNTS_FROM_CENTS = 10_000;

/** A month with a cent of spend is not a month without any. */
const atLeastVisible: MinPointSize = (spendCents) => (spendCents ? 2 : 0);

function highestAmount(months: readonly SpendMonth[], capCents: number | null): number {
    const spends = months.map((entry) => entry.spendCents);
    return Math.max(capCents ?? 0, ...spends);
}

/**
 * One bar per month and the cap as a dashed line. In its own file, so that the page loads the chart
 * library only when there is something to draw. A screen reader gets the table beside it instead.
 */
export function MissionSpendChart({
    months,
    capCents,
    currency,
    spendLabel,
}: MissionSpendChartProps) {
    const locale = useLocale();
    const namesByMonth = new Map(months.map((entry) => [entry.month, entry]));
    const hasOnlyLargeAmounts = highestAmount(months, capCents) >= WHOLE_AMOUNTS_FROM_CENTS;
    const axisDigits = hasOnlyLargeAmounts ? WHOLE_AMOUNT : undefined;

    return (
        <div
            className="h-32 w-full text-text-muted dark:text-text-muted-dark"
            aria-hidden="true"
            data-testid="mission-spend-chart"
        >
            <ResponsiveContainer width="100%" height="100%">
                <BarChart
                    data={[...months]}
                    margin={{ top: 4, right: 0, left: 0, bottom: 0 }}
                    accessibilityLayer={false}
                >
                    <XAxis
                        dataKey="month"
                        tick={{ fontSize: 10, fill: 'currentColor' }}
                        interval={0}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(month: string) => namesByMonth.get(month)?.shortName ?? ''}
                    />
                    <YAxis
                        tick={{ fontSize: 10, fill: 'currentColor' }}
                        tickCount={3}
                        width="auto"
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(cents: number) =>
                            formatMoneyCents(cents, currency, locale, axisDigits)
                        }
                    />
                    <Tooltip
                        formatter={(value) => formatMoneyCents(Number(value), currency, locale)}
                        labelFormatter={(month) => namesByMonth.get(String(month))?.fullName ?? ''}
                        cursor={{ fill: 'rgba(148, 163, 184, 0.15)', stroke: 'none' }}
                        contentStyle={{
                            background: 'rgba(15, 23, 42, 0.9)',
                            border: '1px solid rgba(148, 163, 184, 0.2)',
                            borderRadius: 6,
                            fontSize: 12,
                        }}
                        labelStyle={{ color: '#cbd5e1' }}
                        itemStyle={{ color: '#f1f5f9' }}
                    />
                    {capCents !== null && (
                        <ReferenceLine
                            y={capCents}
                            ifOverflow="extendDomain"
                            stroke="currentColor"
                            strokeDasharray="4 3"
                        />
                    )}
                    <Bar
                        dataKey="spendCents"
                        name={spendLabel}
                        fill="#3b82f6"
                        radius={[2, 2, 0, 0]}
                        maxBarSize={24}
                        minPointSize={atLeastVisible}
                    />
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
}
