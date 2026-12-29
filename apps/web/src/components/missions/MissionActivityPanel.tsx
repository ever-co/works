'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useDateTimeText, useRelativeTimeText } from '@/components/ui/show-datetime';
import type { MissionActivityEntry } from '@/lib/api/missions';
import { getMissionActivityAction } from '@/app/actions/dashboard/missions';
import { cn } from '@/lib/utils/cn';
import { missionActivityText, type MissionTranslator } from './mission-activity-text';

const sectionCard =
    'rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5';

const mutedText = 'text-xs text-text-muted dark:text-text-muted-dark';

/** The event that stops a Mission gets the danger dot. */
const STOPPED_ACTION_TYPE = 'mission_failed';

/** An event written since the first page moves the later pages down by one: show no row twice. */
function withoutRepeats(
    known: readonly MissionActivityEntry[],
    next: readonly MissionActivityEntry[],
): MissionActivityEntry[] {
    const knownIds = new Set(known.map((entry) => entry.id));
    const added = next.filter((entry) => !knownIds.has(entry.id));
    return [...known, ...added];
}

/**
 * **Activity**: what this Mission did, newest first, from `GET /me/missions/:id/activity`. Only the
 * owner may read it, so a colleague who can open the Mission gets a sentence instead of an error.
 */
export function MissionActivityPanel({
    missionId,
    isOwner,
    isScheduled,
    version = 0,
}: {
    missionId: string;
    isOwner: boolean;
    /** The type the Mission has today, for the runs that do not store what started them. */
    isScheduled: boolean;
    /** Changes when the page did something that writes an event; the box then reads again. */
    version?: number;
}) {
    const t = useTranslations('dashboard.missionDetail');
    const dateTimeText = useDateTimeText();
    const relativeTimeText = useRelativeTimeText();
    const [entries, setEntries] = useState<readonly MissionActivityEntry[]>([]);
    const [total, setTotal] = useState<number | null>(null);
    const [isReading, setIsReading] = useState(true);
    const [failedOffset, setFailedOffset] = useState<number | null>(null);
    const latestRead = useRef(0);

    const read = useCallback(
        async (offset: number) => {
            latestRead.current += 1;
            const thisRead = latestRead.current;
            const isOutdated = () => thisRead !== latestRead.current;
            setIsReading(true);
            setFailedOffset(null);
            try {
                const page = await getMissionActivityAction(missionId, offset);
                if (isOutdated()) return;
                setEntries((known) => withoutRepeats(offset === 0 ? [] : known, page.data));
                setTotal(page.meta.total);
                setIsReading(false);
            } catch {
                if (isOutdated()) return;
                setFailedOffset(offset);
                setIsReading(false);
            }
        },
        [missionId],
    );

    useEffect(() => {
        if (!isOwner) return;
        void read(0);
        return () => {
            latestRead.current += 1;
        };
    }, [isOwner, read, version]);

    const hasFailed = failedOffset !== null;
    const isFirstRead = total === null && !hasFailed;
    const isEmpty = total !== null && entries.length === 0;
    const hasMore = total !== null && entries.length < total;

    return (
        <section className={sectionCard} data-testid="mission-activity">
            <div className="flex items-center gap-2.5 mb-4">
                <div className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 border bg-surface-secondary dark:bg-surface-secondary-dark border-border/60 dark:border-border-dark/60">
                    <Activity className="w-3.5 h-3.5 text-text-secondary dark:text-text-secondary-dark" />
                </div>
                <h2 className="text-sm font-semibold text-text dark:text-text-dark">
                    {t('sections.activity')}
                </h2>
            </div>
            {!isOwner && <p className={mutedText}>{t('activity.ownerOnly')}</p>}
            {isOwner && isFirstRead && <p className={mutedText}>{t('activity.loading')}</p>}
            {isOwner && isEmpty && !hasFailed && (
                <p className={mutedText} data-testid="mission-activity-empty">
                    {t('activity.empty')}
                </p>
            )}
            {entries.length > 0 && (
                <ol className="space-y-3 border-s border-border/60 dark:border-border-dark/60 ms-1">
                    {entries.map((entry) => (
                        <ActivityRow
                            key={entry.id}
                            entry={entry}
                            isScheduled={isScheduled}
                            t={t}
                            when={relativeTimeText(entry.createdAt)}
                            exactTime={dateTimeText(entry.createdAt)}
                        />
                    ))}
                </ol>
            )}
            {hasFailed && (
                <div className="mt-3 flex flex-wrap items-center gap-3" role="alert">
                    <p className="text-xs text-danger">{t('activity.unavailable')}</p>
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void read(failedOffset)}
                    >
                        {t('activity.tryAgain')}
                    </Button>
                </div>
            )}
            {hasMore && !hasFailed && (
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="mt-3"
                    loading={isReading}
                    onClick={() => void read(entries.length)}
                    data-testid="mission-activity-more"
                >
                    {t('activity.showMore')}
                </Button>
            )}
        </section>
    );
}

function ActivityRow({
    entry,
    isScheduled,
    t,
    when,
    exactTime,
}: {
    entry: MissionActivityEntry;
    isScheduled: boolean;
    t: MissionTranslator;
    when: string;
    exactTime: string;
}) {
    const { title, notes } = missionActivityText(entry, isScheduled, t);
    const hasStopped = entry.actionType === STOPPED_ACTION_TYPE;
    const dotColor = hasStopped ? 'bg-danger' : 'bg-border dark:bg-border-dark';

    return (
        <li className="relative ps-4 text-xs" data-testid="mission-activity-row">
            <span
                aria-hidden
                className={cn('absolute -start-1 top-1 h-2 w-2 rounded-full', dotColor)}
            />
            <p className="wrap-break-word text-text dark:text-text-dark">{title}</p>
            {notes.map((note) => (
                <p
                    key={note}
                    dir="auto"
                    className="mt-0.5 wrap-break-word text-text-secondary dark:text-text-secondary-dark"
                >
                    {note}
                </p>
            ))}
            <time
                dateTime={entry.createdAt}
                title={exactTime}
                className="mt-0.5 block text-[11px] text-text-muted dark:text-text-muted-dark"
                suppressHydrationWarning
            >
                {when}
            </time>
        </li>
    );
}
