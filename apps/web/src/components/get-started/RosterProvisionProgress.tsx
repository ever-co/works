'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { AlertTriangle, Check, CircleDashed, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { getRosterState } from '@/app/actions/onboarding/roster';
import type { RosterStateResponse } from '@/lib/api/onboarding';
import type { LaneOutcome, RosterLaneHolder, RosterLaneResult } from '@ever-works/contracts/api';
import { RosterFilledLaneNote } from './RosterFilledLaneNote';
import { RosterIntroduction } from './RosterIntroduction';

/** How often the panel asks what happened, while a run is still going. */
export const ROSTER_POLL_INTERVAL_MS = 2_000;
/** After this the panel stops asking and says so, rather than spinning forever. */
export const ROSTER_STALL_AFTER_MS = 150_000;

const IN_FLIGHT = new Set(['queued', 'creating', 'binding']);

export interface RosterProvisionProgressProps {
    readonly runId: string;
    /** Injected by specs; production polls for itself. */
    readonly initialState?: RosterStateResponse;
    readonly onRetry?: () => void;
    readonly onFinished?: () => void;
    /**
     * Fires when a link takes the person to another page. The setup wizard is
     * a dialog over the dashboard and stays open while the page behind it
     * changes, so it closes itself here.
     */
    readonly onLeave?: () => void;
}

/**
 * AW-20 P1 — what provisioning is doing, lane by lane.
 *
 * The panel exists because a half-finished roster is the normal unhappy
 * case, not an exception: a plan runs out of seats on the third lane, a
 * name is taken, one skill will not attach. A spinner that resolves into
 * "something went wrong" would leave the user with agents they cannot
 * see and no way to finish the job. So every lane names its own outcome,
 * while the run is still going, and every terminal state offers the one
 * action that moves it forward.
 *
 * Polling stops at a terminal state, and stops after
 * {@link ROSTER_STALL_AFTER_MS} regardless: a panel that polls forever is
 * indistinguishable from one that is working, and only one of those is
 * honest.
 */
export function RosterProvisionProgress({
    runId,
    initialState,
    onRetry,
    onFinished,
    onLeave,
}: RosterProvisionProgressProps) {
    const t = useTranslations('onboarding.provisioning');
    const [state, setState] = useState<RosterStateResponse | null>(initialState ?? null);
    const [stalled, setStalled] = useState(false);
    const [introOpen, setIntroOpen] = useState(false);
    const finishedRef = useRef(false);

    const record = state?.provisioning ?? null;
    const runState = record?.runId === runId ? record.state : (state?.state ?? 'queued');
    const inFlight = IN_FLIGHT.has(runState);

    const poll = useCallback(async () => {
        const result = await getRosterState();
        if (result.success && result.data) setState(result.data);
    }, []);

    useEffect(() => {
        if (initialState || !inFlight || stalled) return;
        let cancelled = false;
        const startedAt = Date.now();
        const timer = setInterval(() => {
            if (cancelled) return;
            if (Date.now() - startedAt >= ROSTER_STALL_AFTER_MS) {
                setStalled(true);
                clearInterval(timer);
                return;
            }
            void poll();
        }, ROSTER_POLL_INTERVAL_MS);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [inFlight, initialState, poll, stalled]);

    useEffect(() => {
        if (inFlight || finishedRef.current) return;
        finishedRef.current = true;
        onFinished?.();
    }, [inFlight, onFinished]);

    const lanes: readonly RosterLaneResult[] = record?.lanes ?? [];
    const done = lanes.filter(
        (lane) => lane.outcome === 'created' || lane.outcome === 'reused',
    ).length;
    const total = lanes.length;
    const outOfSeats = ranOutOfSeats(lanes);
    const heldElsewhere = everyLaneHeldElsewhere(lanes);
    const failedForAnotherReason = !outOfSeats && !heldElsewhere;

    // Declared here rather than at module scope so they keep next-intl's
    // inferred key typing: a message key that does not exist is a compile
    // error, not a MISSING_MESSAGE in front of a new user.
    const headline = (): string => {
        if (stalled) return t('stalledTitle');
        if (runState === 'failed') return t('failedTitle');
        if (runState === 'ready') return t('readyTitle');
        if (runState === 'partial') return t('partialHeadline');
        return t('working');
    };

    /**
     * Why a partial run stopped short: the plan's seats, or how many agents
     * were not set up. Nothing checked the seats in the second case, so the
     * text says nothing about them.
     */
    const partialBody = (): string => {
        if (outOfSeats) return t('noSeatsPartialBody');
        return t('partialBody', { count: Math.max(0, total - done) });
    };

    /**
     * What one lane's row says. A lane still `pending` while the run is in
     * flight is being worked on; the same lane after the run ended was
     * never reached — different facts, different words.
     */
    const outcomeLabel = (lane: RosterLaneResult): string => {
        if (lane.outcome === 'created') {
            return lane.finalName
                ? t('renamed', { finalName: lane.finalName, requestedName: lane.requestedName })
                : t('outcomes.created');
        }
        if (lane.outcome === 'reused') return t('outcomes.reused');
        if (lane.outcome === 'skippedNoSeat') return t('outcomes.skippedNoSeat');
        if (lane.outcome === 'failed') {
            switch (lane.failureReason) {
                case 'nameUnavailable':
                    return t('failures.nameUnavailable');
                case 'noSeat':
                    return t('failures.noSeat');
                case 'permissionDenied':
                    return t('failures.permissionDenied');
                case 'timedOut':
                    return t('failures.timedOut');
                default:
                    return t('failures.unknown');
            }
        }
        if (runState === 'binding') return t('outcomes.binding');
        if (IN_FLIGHT.has(runState)) return t('outcomes.working');
        return t('outcomes.pending');
    };

    /** A lane another Agent of the person fills names that Agent, with a way to it. */
    const outcomeText = (lane: RosterLaneResult): ReactNode => {
        const filledBy = filledByOf(lane);
        if (filledBy === null) return outcomeLabel(lane);
        return (
            <RosterFilledLaneNote
                filledBy={filledBy}
                isArchived={lane.failureReason === 'filledByArchivedAgent'}
                onLeave={onLeave}
            />
        );
    };

    return (
        <div
            className="space-y-5 max-w-3xl"
            aria-live="polite"
            data-testid="roster-provision-progress"
        >
            <header>
                <h3 className="text-lg font-semibold text-text dark:text-text-dark">
                    {headline()}
                </h3>
                <p
                    className="mt-1 text-sm text-text-muted dark:text-text-muted-dark tabular-nums"
                    data-testid="roster-provision-counter"
                >
                    {t('progress', { done, total })}
                </p>
            </header>

            <ul className="space-y-1.5" data-testid="roster-provision-lanes">
                {lanes.map((lane) => (
                    <li
                        key={lane.laneKey}
                        data-testid={`roster-provision-lane-${lane.laneKey}`}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border dark:border-border-dark px-3 py-2 text-sm"
                    >
                        <span className="flex items-center gap-2 text-text dark:text-text-dark">
                            <OutcomeIcon outcome={lane.outcome} />
                            {lane.finalName ?? lane.requestedName}
                        </span>
                        <span className="text-xs text-text-muted dark:text-text-muted-dark text-end">
                            {outcomeText(lane)}
                        </span>
                    </li>
                ))}
            </ul>

            {inFlight && !stalled ? (
                <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('hint')}</p>
            ) : null}

            {stalled ? (
                <div className="space-y-2" data-testid="roster-provision-stalled">
                    <p className="text-sm text-text dark:text-text-dark">{t('stalledTitle')}</p>
                    <p className="text-xs text-text-muted dark:text-text-muted-dark">
                        {t('stalledBody', { done, total })}
                    </p>
                    <div className="flex gap-2">
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                                setStalled(false);
                                void poll();
                            }}
                        >
                            {t('keepWaiting')}
                        </Button>
                        <Button size="sm" onClick={() => onRetry?.()}>
                            {t('retry')}
                        </Button>
                    </div>
                </div>
            ) : null}

            {!inFlight && !stalled && runState === 'partial' ? (
                <div className="space-y-2" data-testid="roster-provision-partial">
                    <p className="text-sm text-text dark:text-text-dark">
                        {t('partialTitle', { done, total })}
                    </p>
                    <p className="text-xs text-text-muted dark:text-text-muted-dark">
                        {partialBody()}
                    </p>
                    <div className="flex gap-2">
                        {outOfSeats && <SeePlansLink label={t('seePlans')} onLeave={onLeave} />}
                        <Button size="sm" variant="secondary" onClick={() => onRetry?.()}>
                            {t('finishNow')}
                        </Button>
                    </div>
                </div>
            ) : null}

            {!inFlight && !stalled && runState === 'failed' ? (
                <div className="space-y-2" data-testid="roster-provision-failed">
                    {outOfSeats && (
                        <>
                            <p className="text-sm text-text dark:text-text-dark">
                                {t('noSeatsTitle')}
                            </p>
                            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                {t('noSeatsBody')}
                            </p>
                            <div className="flex gap-2">
                                <SeePlansLink label={t('seePlans')} onLeave={onLeave} />
                                <Button size="sm" variant="secondary" onClick={() => onRetry?.()}>
                                    {t('backToTeam')}
                                </Button>
                            </div>
                        </>
                    )}
                    {heldElsewhere && (
                        <>
                            <p className="text-sm text-text dark:text-text-dark">
                                {t('heldElsewhereTitle')}
                            </p>
                            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                {t('heldElsewhereBody')}
                            </p>
                            <Button size="sm" variant="secondary" onClick={() => onRetry?.()}>
                                {t('backToTeam')}
                            </Button>
                        </>
                    )}
                    {failedForAnotherReason && (
                        <>
                            <p className="text-sm text-text dark:text-text-dark">
                                {t('failedTitle')}
                            </p>
                            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                {t('failedBody')}
                            </p>
                            <Button size="sm" onClick={() => onRetry?.()}>
                                {t('retry')}
                            </Button>
                        </>
                    )}
                </div>
            ) : null}

            {!inFlight && !stalled && (runState === 'ready' || runState === 'partial') ? (
                <Button
                    size="sm"
                    data-testid="roster-provision-open-intro"
                    onClick={() => setIntroOpen(true)}
                >
                    {t('meetThem')}
                </Button>
            ) : null}

            <RosterIntroduction
                open={introOpen}
                agents={state?.agents ?? []}
                onClose={() => setIntroOpen(false)}
            />
        </div>
    );
}

/** True when at least one lane was not set up because the plan had no seat left for it. */
function ranOutOfSeats(lanes: readonly RosterLaneResult[]): boolean {
    return lanes.some((lane) => {
        const skipped = lane.outcome === 'skippedNoSeat';
        const refusedForSeat = lane.outcome === 'failed' && lane.failureReason === 'noSeat';
        return skipped || refusedForSeat;
    });
}

function isHeldByAnotherAgent(lane: RosterLaneResult): boolean {
    const isFilledElsewhere = lane.failureReason === 'filledInOtherWorkspace';
    const isFilledByArchived = lane.failureReason === 'filledByArchivedAgent';
    const namesAHolder = isFilledElsewhere || isFilledByArchived;
    return lane.outcome === 'failed' && namesAHolder;
}

/** The Agent that keeps a failed lane, when the run named one. */
function filledByOf(lane: RosterLaneResult): RosterLaneHolder | null {
    if (!isHeldByAnotherAgent(lane)) return null;
    return lane.filledBy ?? null;
}

/** Trying again gives the same answer when another Agent of the person holds every lane. */
function everyLaneHeldElsewhere(lanes: readonly RosterLaneResult[]): boolean {
    if (lanes.length === 0) return false;
    return lanes.every(isHeldByAnotherAgent);
}

/** The way to the plans, where seats are added. */
function SeePlansLink({
    label,
    onLeave,
}: {
    readonly label: string;
    readonly onLeave?: () => void;
}) {
    return (
        <Button size="sm" asChild>
            <Link
                href={ROUTES.DASHBOARD_SETTINGS_BILLING}
                onClick={onLeave}
                data-testid="roster-provision-see-plans"
            >
                {label}
            </Link>
        </Button>
    );
}

function OutcomeIcon({ outcome }: { readonly outcome: LaneOutcome }) {
    if (outcome === 'created' || outcome === 'reused') {
        return <Check className="h-4 w-4 shrink-0" aria-hidden />;
    }
    if (outcome === 'skippedNoSeat') {
        return <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />;
    }
    if (outcome === 'failed') return <X className="h-4 w-4 shrink-0" aria-hidden />;
    return <CircleDashed className="h-4 w-4 shrink-0 animate-pulse" aria-hidden />;
}
