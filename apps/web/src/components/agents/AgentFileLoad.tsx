'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { LoadMeter } from '@/components/memory/LoadMeter';
import type { AgentContextFile, AgentContextLoad, AgentFileName } from '@/lib/api/agents';

/** How much of the open file an Agent reads, and which part of it is skipped (AW-07, FR-42). */
export function AgentFileLoad({
    name,
    load,
    text,
}: {
    name: AgentFileName;
    load: AgentContextLoad;
    /** The saved text `load` was measured from. */
    text: string;
}) {
    const t = useTranslations('dashboard.agentsPage.instructionLoad');
    const file = load.files.find((candidate) => candidate.name === name);
    const section = load.sections.find((candidate) => candidate.name === file?.section);

    if (!file) return null;
    if (!section) return <Note>{t('settingsOnly')}</Note>;

    // The permissions an Agent has are listed after TOOLS.md, under the same limit.
    const addedTokens = section.usedTokens - file.tokens;
    const hasAddedList = name === 'TOOLS.md' && addedTokens > 0;
    const isSameText = file.characters === text.length;
    const isCut = file.skippedCharacters > 0 && isSameText;

    return (
        <div className="space-y-2" data-testid="agent-file-load">
            <LoadMeter label={t('fileLabel', { file: name })} use={section} />
            {section.budgetTokens === null ? <Note>{t('noOwnLimit')}</Note> : null}
            {hasAddedList ? (
                <Note>{t('toolsAdded', { amount: t('tokens', { count: addedTokens }) })}</Note>
            ) : null}
            {name === 'HEARTBEAT.md' ? <Note>{t('scheduledOnly')}</Note> : null}
            {isCut ? <SkippedPart key={name} file={file} text={text} /> : null}
        </div>
    );
}

function Note({ children }: { children: React.ReactNode }) {
    return <p className="text-xs text-text-muted dark:text-text-muted-dark">{children}</p>;
}

function SkippedPart({ file, text }: { file: AgentContextFile; text: string }) {
    const t = useTranslations('dashboard.agentsPage.instructionLoad');
    const [shown, setShown] = useState(false);
    const skipped = text.slice(0, file.skippedCharacters);
    const amount = t('tokens', { count: file.skippedTokens });

    return (
        <div className="space-y-2 rounded-md border border-danger/40 bg-danger/10 px-3 py-2">
            <div className="space-y-1 text-xs">
                <p className="text-danger">
                    {t('skippedStart', { line: lastLineOf(skipped), amount })}
                </p>
                <p className="text-text-secondary dark:text-text-secondary-dark">{t('rule')}</p>
            </div>
            <Button
                size="sm"
                variant="ghost"
                aria-expanded={shown}
                onClick={() => setShown((isShown) => !isShown)}
            >
                {shown ? t('hideSkipped') : t('showSkipped')}
            </Button>
            {shown ? <MarkedText skipped={skipped} read={text.slice(skipped.length)} /> : null}
        </div>
    );
}

/** The whole file with the skipped part marked, opened at the place where the reading starts. */
function MarkedText({ skipped, read }: { skipped: string; read: string }) {
    const t = useTranslations('dashboard.agentsPage.instructionLoad');
    const box = useRef<HTMLDivElement>(null);
    const start = useRef<HTMLParagraphElement>(null);

    useEffect(() => {
        if (!box.current || !start.current) return;
        const middle = box.current.clientHeight / 2;
        box.current.scrollTop = start.current.offsetTop - middle;
    }, []);

    return (
        <div
            ref={box}
            tabIndex={0}
            role="region"
            aria-label={t('markedLabel')}
            className="relative max-h-80 overflow-auto rounded-md border border-border/60 bg-card font-mono text-xs text-text dark:border-border-dark/60 dark:bg-card-primary-dark dark:text-text-dark"
            data-testid="agent-file-marked"
        >
            <p className="sticky top-0 border-b border-danger/40 bg-card px-3 py-1 font-sans font-medium text-danger dark:bg-card-primary-dark">
                {t('skippedLabel')}
            </p>
            <del
                dir="auto"
                className="block whitespace-pre-wrap break-words bg-danger/10 px-3 py-2 decoration-danger/60"
            >
                {skipped}
            </del>
            <p
                ref={start}
                className="border-y border-success/40 bg-success/10 px-3 py-1 font-sans text-success"
            >
                {t('readingStarts')}
            </p>
            <div dir="auto" className="whitespace-pre-wrap break-words px-3 py-2">
                {read}
            </div>
        </div>
    );
}

function lastLineOf(skipped: string): number {
    return skipped.replace(/\n$/, '').split('\n').length;
}
