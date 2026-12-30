import {
    SOURCE_BACKFILL_ERROR_CODES,
    type SourceBackfillDays,
    type SourceBackfillResult,
    type SourceBackfillUnreadPart,
} from '@ever-works/contracts';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { useFailedAnswerText } from '@/lib/hooks/use-failed-answer-text';
import {
    askBackfillSupport,
    bringInOlderItems,
    type BackfillAnswer,
} from '@/lib/source-backfill-client';

/** `unknown`: the question failed, and `problem` says why. */
type Support = 'checking' | 'unknown' | 'supported' | 'not_supported';

/** What all runs since the last start brought in together. */
export interface OlderItemsOutcome extends SourceBackfillResult {
    days: SourceBackfillDays;
}

const PROBLEM_TEXTS = {
    [SOURCE_BACKFILL_ERROR_CODES.running]: 'running',
    [SOURCE_BACKFILL_ERROR_CODES.notEnabled]: 'notEnabled',
    [SOURCE_BACKFILL_ERROR_CODES.notSupported]: 'notSupported',
} as const;

function problemTextOf(body: unknown) {
    const code = (body as { code?: unknown } | null)?.code;
    const isKnown = typeof code === 'string' && code in PROBLEM_TEXTS;
    if (!isKnown) return null;
    return PROBLEM_TEXTS[code as keyof typeof PROBLEM_TEXTS];
}

function addRun(
    before: OlderItemsOutcome | null,
    run: SourceBackfillResult,
    days: SourceBackfillDays,
): OlderItemsOutcome {
    if (!before) return { ...run, days };
    return {
        ...run,
        days,
        inserted: before.inserted + run.inserted,
        duplicates: before.duplicates + run.duplicates,
        leftOut: before.leftOut + run.leftOut,
        unreadParts: addUnreadParts(before.unreadParts, run.unreadParts),
    };
}

/** A run begins where the one before it stopped, so it can name the same part again. */
function addUnreadParts(
    before: SourceBackfillUnreadPart[] = [],
    fromRun: SourceBackfillUnreadPart[] = [],
): SourceBackfillUnreadPart[] {
    const named = new Set(before.map(({ part }) => part));
    return [...before, ...fromRun.filter(({ part }) => !named.has(part))];
}

/** Brings in older items of a connected source. `name` is the service, for the texts. */
export function useOlderItems(source: string, name: string) {
    const t = useTranslations('dashboard.plugins.olderItems');
    const failedAnswerText = useFailedAnswerText();
    const [support, setSupport] = useState<Support>('checking');
    const [days, setDays] = useState<SourceBackfillDays>(30);
    const [outcome, setOutcome] = useState<OlderItemsOutcome | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const [isReading, setIsReading] = useState(false);

    const problemOf = useCallback(
        ({ status, body }: BackfillAnswer<unknown>) => {
            const key = problemTextOf(body);
            if (key) return t(key, { name });
            // A second try drops what is here already, so it does no harm.
            const options = { fallback: t('failed'), changesNothing: true };
            return failedAnswerText({ status, body }, options);
        },
        [failedAnswerText, name, t],
    );

    const askSupport = useCallback(async () => {
        const answer = await askBackfillSupport(source);
        if (!answer.data) {
            setProblem(problemOf(answer));
            setSupport('unknown');
            return;
        }
        const { supported, running } = answer.data;
        setProblem(running ? t('running', { name }) : null);
        setSupport(supported ? 'supported' : 'not_supported');
    }, [name, problemOf, source, t]);

    useEffect(() => {
        void askSupport();
    }, [askSupport]);

    const checkAgain = () => {
        setSupport('checking');
        void askSupport();
    };

    const read = async (before: OlderItemsOutcome | null) => {
        setIsReading(true);
        setProblem(null);
        setOutcome(before);
        const answer = await bringInOlderItems(source, { days, cursor: before?.nextCursor });
        setIsReading(false);
        if (answer.data) {
            setOutcome(addRun(before, answer.data, days));
        } else {
            setProblem(problemOf(answer));
        }
    };

    const chooseDays = (chosen: SourceBackfillDays) => {
        // The place where a run stopped belongs to the days it was started with.
        setDays(chosen);
        setOutcome(null);
        setProblem(null);
    };

    return {
        support,
        checkAgain,
        days,
        chooseDays,
        start: () => read(null),
        goOn: () => read(outcome),
        isReading,
        outcome,
        problem,
    };
}
