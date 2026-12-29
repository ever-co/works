'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { WindowButton } from '../WindowButton';
import {
    COSTS_WINDOW_DAYS,
    type CostsBreakdown,
    type CostsBreakdownRow,
    type CostsByMeter,
    type CostsWindowDays,
} from '@/lib/api/costs.shared';
import {
    EVERYTHING_ELSE_KEY,
    missionRunsHref,
    toolRunsHref,
    type BreakdownSnapshot,
} from './breakdown.shared';
import { BreakdownPanel } from './BreakdownPanel';
import { BreakdownTable } from './BreakdownTable';
import { MeterTable } from './MeterTable';
import { useBreakdownSection } from './use-breakdown-section';
import { useToolName } from './use-tool-name';

interface UsageBreakdownProps {
    initialWindowDays: CostsWindowDays;
    initialSnapshot: BreakdownSnapshot;
}

function ToolName({ row, windowDays }: { row: CostsBreakdownRow; windowDays: CostsWindowDays }) {
    const t = useTranslations('dashboard.settings.breakdown');
    const toolName = useToolName();
    if (row.key === EVERYTHING_ELSE_KEY) {
        return t('everythingElse');
    }
    if (row.key === null) {
        return t('otherCalls');
    }
    // Chats and builds of a Work call tools outside a run: nothing to open then.
    const hasNoRuns = row.runs === 0;
    if (hasNoRuns) {
        return toolName(row.key);
    }
    return (
        <Link
            href={toolRunsHref(row.key, windowDays)}
            title={t('toolRuns')}
            className="text-primary hover:underline"
        >
            {toolName(row.key)}
        </Link>
    );
}

function MissionName({ row, windowDays }: { row: CostsBreakdownRow; windowDays: CostsWindowDays }) {
    const t = useTranslations('dashboard.settings.breakdown');
    if (row.key === EVERYTHING_ELSE_KEY) {
        return t('everythingElse');
    }
    if (row.key === null) {
        return t('noMission');
    }
    return (
        <Link
            href={missionRunsHref(row.key, windowDays)}
            title={t('missionRuns')}
            className="text-primary hover:underline"
        >
            {row.label ?? t('deletedMission')}
        </Link>
    );
}

/**
 * Breakdown tab of Settings → Usage & Credits: what the spend of a window was for, by tool, by
 * Mission and by who was billed. Each panel is read and retried on its own.
 */
export function UsageBreakdown({ initialWindowDays, initialSnapshot }: UsageBreakdownProps) {
    const t = useTranslations('dashboard.settings.breakdown');
    const tWindow = useTranslations('dashboard.settings.costs.window');
    const [windowDays, setWindowDays] = useState<CostsWindowDays>(initialWindowDays);
    const byTool = useBreakdownSection<CostsBreakdown>(
        'by-tool',
        windowDays,
        initialSnapshot.byTool,
    );
    const byMission = useBreakdownSection<CostsBreakdown>(
        'by-mission',
        windowDays,
        initialSnapshot.byMission,
    );
    const byMeter = useBreakdownSection<CostsByMeter>(
        'by-meter',
        windowDays,
        initialSnapshot.byMeter,
    );

    /** With rows on the screen, only the longer list behind "See all" could not be read. */
    const errorOf = (shown: CostsBreakdown | null, nothingRead: string) => {
        if (shown) return t('error.fullList');
        return nothingRead;
    };

    const chooseWindow = (next: CostsWindowDays) => {
        if (next === windowDays) {
            return;
        }
        setWindowDays(next);
        void byTool.load({ windowDays: next });
        void byMission.load({ windowDays: next });
        void byMeter.load({ windowDays: next });
    };

    return (
        <div className="@container space-y-8" data-testid="usage-breakdown">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h2 className="mb-2 text-xl font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </h2>
                    <p className="text-sm text-text-muted dark:text-text-muted-dark">
                        {t('subtitle')}
                    </p>
                </div>
                <div
                    role="group"
                    aria-label={tWindow('label')}
                    className="flex flex-wrap items-center gap-2"
                >
                    {COSTS_WINDOW_DAYS.map((days) => (
                        <WindowButton
                            key={days}
                            isChosen={windowDays === days}
                            testId={`breakdown-window-${days}`}
                            onClick={() => chooseWindow(days)}
                        >
                            {tWindow('days', { days })}
                        </WindowButton>
                    ))}
                </div>
            </div>

            <div className="grid gap-4 @4xl:grid-cols-2">
                <BreakdownPanel
                    testId="breakdown-by-tool"
                    title={t('panels.tool')}
                    hasData={byTool.data !== null}
                    loading={byTool.loading}
                    failed={byTool.failed}
                    errorText={errorOf(byTool.data, t('error.tool'))}
                    onRetry={byTool.retry}
                >
                    {byTool.data && (
                        <BreakdownTable
                            breakdown={byTool.data}
                            nameHeading={t('columns.tool')}
                            renderName={(row) => <ToolName row={row} windowDays={windowDays} />}
                            seeAllLabel={t('seeAllTools')}
                            loading={byTool.loading}
                            onSeeAll={() => byTool.load({ windowDays, full: true })}
                        />
                    )}
                </BreakdownPanel>

                <BreakdownPanel
                    testId="breakdown-by-mission"
                    title={t('panels.mission')}
                    hasData={byMission.data !== null}
                    loading={byMission.loading}
                    failed={byMission.failed}
                    errorText={errorOf(byMission.data, t('error.mission'))}
                    onRetry={byMission.retry}
                >
                    {byMission.data && (
                        <BreakdownTable
                            breakdown={byMission.data}
                            nameHeading={t('columns.mission')}
                            renderName={(row) => <MissionName row={row} windowDays={windowDays} />}
                            seeAllLabel={t('seeAllMissions')}
                            loading={byMission.loading}
                            onSeeAll={() => byMission.load({ windowDays, full: true })}
                        />
                    )}
                </BreakdownPanel>
            </div>

            <BreakdownPanel
                testId="breakdown-by-meter"
                title={t('panels.meter')}
                hasData={byMeter.data !== null}
                loading={byMeter.loading}
                failed={byMeter.failed}
                errorText={t('error.meter')}
                onRetry={byMeter.retry}
            >
                {byMeter.data && <MeterTable byMeter={byMeter.data} />}
            </BreakdownPanel>
        </div>
    );
}
