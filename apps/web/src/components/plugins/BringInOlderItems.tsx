'use client';

import {
    SOURCE_BACKFILL_DAYS,
    type SourceBackfillDays,
    type SourceBackfillStop,
} from '@ever-works/contracts';
import { History, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import type { UserPlugin } from '@/lib/api/plugins';
import { namesByReason, NotRead, serviceName } from './EventSourceFailure';
import { useOlderItems, type OlderItemsOutcome } from './use-older-items';

const WHY_STOPPED = {
    credential_rejected: 'stopped.credentialRejected',
    permission_missing: 'stopped.permissionMissing',
    not_a_member: 'stopped.notAMember',
    rate_limited: 'stopped.rateLimited',
    unreachable: 'stopped.unreachable',
    failed: 'stopped.failed',
    not_configured: 'stopped.notConfigured',
} as const satisfies Record<SourceBackfillStop, string>;

function Muted({ children }: { children: ReactNode }) {
    return (
        <p className="wrap-anywhere text-sm text-text-muted dark:text-text-muted-dark">
            {children}
        </p>
    );
}

function Problem({ children }: { children: ReactNode }) {
    return (
        <p className="wrap-anywhere rounded-lg border border-warning/20 bg-warning/10 p-3 text-sm text-text dark:text-text-dark">
            {children}
        </p>
    );
}

/**
 * Lets a person bring in what happened in a connected service before it was connected. Shown for the
 * connectors that are read by themselves; those that cannot look back say so in one line.
 */
export function BringInOlderItems({ plugin }: { plugin: UserPlugin }) {
    const isSource = plugin.capabilities.includes('event-source');
    const canBeRead = plugin.enabled && plugin.state !== 'error';
    if (!isSource || !canBeRead) return null;

    return <OlderItems source={plugin.pluginId} name={serviceName(plugin)} />;
}

function OlderItems({ source, name }: { source: string; name: string }) {
    const t = useTranslations('dashboard.plugins.olderItems');
    const items = useOlderItems(source, name);
    const { support, days, isReading, outcome, problem } = items;

    if (support === 'checking') {
        return (
            <div className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 shrink-0 animate-spin text-text-muted dark:text-text-muted-dark" />
                <Muted>{t('checking', { name })}</Muted>
            </div>
        );
    }
    if (support === 'not_supported') {
        return <Muted>{t('notSupported', { name })}</Muted>;
    }
    if (support === 'unknown') {
        return (
            <div className="space-y-2" role="alert">
                <Problem>{problem}</Problem>
                <Button size="sm" variant="secondary" onClick={items.checkAgain}>
                    {t('tryAgain')}
                </Button>
            </div>
        );
    }

    const canGoOn = Boolean(outcome?.nextCursor);

    return (
        <section
            aria-label={t('title')}
            className="rounded-xl border border-border bg-surface p-4 dark:border-border-dark dark:bg-surface-dark"
        >
            <div className="space-y-1">
                <h2 className="flex items-center gap-2 text-sm font-medium text-text dark:text-text-dark">
                    <History className="w-4 h-4 shrink-0 text-text-muted dark:text-text-muted-dark" />
                    {t('title')}
                </h2>
                <Muted>{t('description', { name })}</Muted>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
                <Select
                    size="sm"
                    className="w-40"
                    aria-label={t('howFar')}
                    value={String(days)}
                    disabled={isReading}
                    onValueChange={(value) => items.chooseDays(Number(value) as SourceBackfillDays)}
                >
                    {SOURCE_BACKFILL_DAYS.map((choice) => (
                        <option key={choice} value={String(choice)}>
                            {t('days', { days: choice })}
                        </option>
                    ))}
                </Select>
                {canGoOn ? (
                    <>
                        <Button size="sm" onClick={items.goOn} loading={isReading}>
                            {t('goOn')}
                        </Button>
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={items.start}
                            disabled={isReading}
                        >
                            {t('startOver')}
                        </Button>
                    </>
                ) : (
                    <Button size="sm" onClick={items.start} loading={isReading}>
                        {t('start')}
                    </Button>
                )}
            </div>

            {/* Always there, so that a screen reader announces what appears in it. */}
            <div className="*:mt-3" role="status">
                {outcome && <Outcome outcome={outcome} name={name} isReading={isReading} />}
                {isReading && <Muted>{t('reading', { name })}</Muted>}
                {problem && <Problem>{problem}</Problem>}
            </div>
        </section>
    );
}

interface OutcomeProps {
    outcome: OlderItemsOutcome;
    name: string;
    /** The next run goes on already, so what to do next is left out. */
    isReading: boolean;
}

function Outcome({ outcome, name, isReading }: OutcomeProps) {
    const t = useTranslations('dashboard.plugins.olderItems');
    const { days, inserted, duplicates, leftOut, complete, nextCursor, stoppedBy } = outcome;
    const { unreadParts = [] } = outcome;

    const isEverythingRead = complete && unreadParts.length === 0;
    const wasAnythingRead = inserted + duplicates + leftOut > 0;
    if (isEverythingRead && !wasAnythingRead) {
        return <Muted>{t('nothing', { name, days })}</Muted>;
    }

    const isMoreLeft = Boolean(nextCursor) && !stoppedBy && !isReading;
    const whyStopped = isReading ? undefined : stoppedBy;
    const partsToName = isReading ? [] : unreadParts;
    return (
        <>
            {wasAnythingRead && (
                <p className="text-sm font-medium text-text dark:text-text-dark">
                    {t('added', { inserted, duplicates })}
                </p>
            )}
            {leftOut > 0 && <Muted>{t('leftOut', { count: leftOut })}</Muted>}
            {isEverythingRead && <Muted>{t('complete', { days })}</Muted>}
            {isMoreLeft && <Muted>{t('more')}</Muted>}
            {namesByReason(partsToName).map(([reason, names]) => (
                <Problem key={reason}>
                    <NotRead names={names} /> {t(WHY_STOPPED[reason], { name })}
                </Problem>
            ))}
            {whyStopped && <Problem>{t(WHY_STOPPED[whyStopped], { name })}</Problem>}
        </>
    );
}
