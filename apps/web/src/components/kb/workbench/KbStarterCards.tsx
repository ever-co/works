'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import type { KbDocumentClass } from '@ever-works/contracts';
import { KbAddDocButton } from '@/components/works/detail/kb/KbAddDocButton';

/** The classes that change every text a Work writes, in the order most people have them. */
const STARTER_CLASSES = [
    'brand',
    'legal',
    'personas',
    'glossary',
    'style',
] as const satisfies readonly KbDocumentClass[];

type StarterClass = (typeof STARTER_CLASSES)[number];

/**
 * What an empty Knowledge Base offers in the middle of the workbench
 * (spec section 14.7): one card per document worth writing first. "Create
 * document" opens the same dialog as "New document", with the class, a title
 * and a short outline already filled in.
 */
export function KbStarterCards({ workId }: { workId: string }) {
    const t = useTranslations('dashboard.workDetail.kb.starters');
    return (
        <section data-testid="kb-starter-cards" className="flex w-full max-w-3xl flex-col gap-4">
            <header className="flex flex-col gap-1">
                <h3 className="text-base font-semibold text-text dark:text-text-dark">
                    {t('heading')}
                </h3>
                <p className="text-text-secondary dark:text-text-secondary-dark/80">{t('lead')}</p>
            </header>
            <ul className="grid gap-3 text-start sm:grid-cols-2 xl:grid-cols-3">
                {STARTER_CLASSES.map((cls) => (
                    <StarterCard key={cls} workId={workId} cls={cls} />
                ))}
            </ul>
        </section>
    );
}

function StarterCard({ workId, cls }: { workId: string; cls: StarterClass }) {
    const t = useTranslations('dashboard.workDetail.kb.starters');
    const tAddDoc = useTranslations('dashboard.workDetail.kb.addDoc');
    const headingId = useId();
    const starter = {
        class: cls,
        title: t(`${cls}.documentTitle`),
        body: t(`${cls}.outline`),
    };
    return (
        <li className="flex flex-col gap-2 rounded-lg border border-border p-4 dark:border-border-dark">
            <h4 id={headingId} className="text-sm font-medium text-text dark:text-text-dark">
                {t(`${cls}.title`)}
            </h4>
            <p className="flex-1 text-xs text-text-secondary dark:text-text-secondary-dark/80">
                {t(`${cls}.text`)}
            </p>
            <KbAddDocButton
                workId={workId}
                starter={starter}
                variant="ghost"
                describedBy={headingId}
                testId={`kb-starter-${cls}`}
                className="self-start border border-border dark:border-border-dark"
            >
                {tAddDoc('confirm')}
            </KbAddDocButton>
        </li>
    );
}
