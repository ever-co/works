'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { PublishedActivityLineDto } from '@ever-works/contracts/api';
import { APP_NAME } from '@/lib/constants';
import { usePublishedAge } from './PublishedAge';

/** Turns a published line into a sentence, or `null` when this version has no words for its kind. */
function usePublishedSentence(): (line: PublishedActivityLineDto) => ReactNode {
    const t = useTranslations('share');
    const tFeed = useTranslations('dashboard.feed.narration');
    // The narration key is data from the API; `has` checks it at runtime.
    const isKnown = tFeed.has as unknown as (key: string) => boolean;
    const sentence = tFeed.rich as unknown as (
        key: string,
        values: Record<string, unknown>,
    ) => ReactNode;

    function actorOf(line: PublishedActivityLineDto): string {
        if (line.actorKind === 'system') return APP_NAME;
        return line.actorName ?? t('someone');
    }

    return (line) => {
        const { key, params } = line.narration;
        const actor = actorOf(line);
        const b = (chunks: ReactNode) => (
            <span className="font-medium text-text dark:text-text-dark">{chunks}</span>
        );

        // A move names one of the four published columns, not the status behind it.
        if (key === 'taskTransitioned') return t.rich('moved', { actor, to: String(params.to), b });
        if (!isKnown(key)) return null;
        return sentence(key, { ...params, actor, b });
    };
}

export function PublishedActivity({
    lines,
    now,
}: {
    lines: PublishedActivityLineDto[];
    now: number;
}) {
    const t = useTranslations('share');
    const sentenceOf = usePublishedSentence();
    const ageOf = usePublishedAge(now);

    const sentences = lines
        .map((line, index) => ({ id: `${index}-${line.at}`, at: line.at, text: sentenceOf(line) }))
        .filter((line) => line.text !== null);
    if (sentences.length === 0) return null;

    return (
        <section aria-labelledby="published-activity" className="space-y-3">
            <h2
                id="published-activity"
                className="text-sm font-semibold text-text dark:text-text-dark"
            >
                {t('recently')}
            </h2>
            <ul className="divide-y divide-border dark:divide-border-dark rounded-lg border border-card-border dark:border-border-dark bg-card dark:bg-card-primary-dark">
                {sentences.map((line) => (
                    <li
                        key={line.id}
                        className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                    >
                        <p className="min-w-0 break-words text-sm text-text-secondary dark:text-text-secondary-dark">
                            {line.text}
                        </p>
                        <time
                            dateTime={line.at}
                            className="shrink-0 text-xs text-text-muted dark:text-text-secondary-dark"
                        >
                            {ageOf(line.at)}
                        </time>
                    </li>
                ))}
            </ul>
        </section>
    );
}
