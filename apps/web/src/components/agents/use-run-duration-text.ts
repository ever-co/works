import { useMemo } from 'react';
import { useDurationUnitText } from '@/lib/hooks/use-duration-unit-text';

const NO_DURATION = '—';

function isDuration(ms: number): boolean {
    return Number.isFinite(ms) && ms >= 0;
}

/**
 * How long a run or a tool call took, in the page's language: `3m 20s` in
 * English, `3 Min. 20 Sek.` in German.
 */
export function useRunDurationText() {
    const unitText = useDurationUnitText();

    return useMemo(() => {
        /** Whole seconds and up: a run. */
        const run = (ms: number): string => {
            if (!isDuration(ms)) return NO_DURATION;
            const seconds = Math.floor(ms / 1000);
            if (seconds < 60) return unitText(seconds, 'second');
            const minutes = Math.floor(seconds / 60);
            if (minutes < 60) {
                return `${unitText(minutes, 'minute')} ${unitText(seconds % 60, 'second')}`;
            }
            const hours = Math.floor(minutes / 60);
            return `${unitText(hours, 'hour')} ${unitText(minutes % 60, 'minute')}`;
        };

        /**
         * A tool call mostly ends in tens of milliseconds, which `run` would
         * round to "0s".
         */
        const toolCall = (ms: number): string => {
            if (!isDuration(ms)) return NO_DURATION;
            if (ms < 1000) return unitText(ms, 'millisecond');
            return run(ms);
        };

        /** One unit with a decimal: a row of the Activity table. */
        const activityRow = (ms: number | null): string => {
            if (ms === null) return NO_DURATION;
            if (ms < 1000) return unitText(ms, 'millisecond');
            return unitText(ms / 1000, 'second', { fraction: 1 });
        };

        return { run, toolCall, activityRow };
    }, [unitText]);
}
