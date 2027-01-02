import { useCallback, useEffect, useRef, useState } from 'react';
import { getMissionLiveRunsAction } from '@/app/actions/dashboard/missions';
import { RUNS_POLL_INTERVAL_MS } from '@/components/runs/runs.shared';
import { isStillMoving, type MissionLiveRuns } from './mission-live-runs';

interface LiveRunsAnswer {
    live: MissionLiveRuns;
    /** When it arrived: how long a run has been going is counted up to here. */
    readAt: number;
}

/**
 * What is going on now for a Mission. Asks again every few seconds while something moves and the
 * tab is in front, and once when the person comes back to the tab.
 */
export function useMissionLiveRuns(missionId: string, version: number) {
    const [answer, setAnswer] = useState<LiveRunsAnswer | null>(null);
    const [hasFailed, setHasFailed] = useState(false);
    const latestRead = useRef(0);
    const isReading = useRef(false);

    const read = useCallback(async () => {
        latestRead.current += 1;
        const thisRead = latestRead.current;
        const isOutdated = () => thisRead !== latestRead.current;
        isReading.current = true;
        try {
            const live = await getMissionLiveRunsAction(missionId);
            if (isOutdated()) return;
            setAnswer({ live, readAt: Date.now() });
            setHasFailed(false);
        } catch {
            if (isOutdated()) return;
            setHasFailed(true);
        }
        isReading.current = false;
    }, [missionId]);

    useEffect(() => {
        void read();
        return () => {
            latestRead.current += 1;
        };
    }, [read, version]);

    const refresh = useCallback(() => {
        const isHidden = document.visibilityState === 'hidden';
        if (isHidden || isReading.current) return;
        void read();
    }, [read]);

    useEffect(() => {
        document.addEventListener('visibilitychange', refresh);
        return () => document.removeEventListener('visibilitychange', refresh);
    }, [refresh]);

    const isMoving = answer !== null && isStillMoving(answer.live);
    useEffect(() => {
        if (!isMoving) return;
        const timer = setInterval(refresh, RUNS_POLL_INTERVAL_MS);
        return () => clearInterval(timer);
    }, [isMoving, refresh]);

    return { answer, hasFailed, readAgain: read };
}
