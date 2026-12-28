'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

interface Props {
    /** The browser holds the text, so it is still there after a reload. */
    isKept: boolean;
    onDiscard: () => void;
}

/** Says that the unsent text is kept, and lets the person drop it after a second click. */
export function ComposerDraftNote({ isKept, onDiscard }: Props) {
    const t = useTranslations('dashboard.agentsPage.agentInbox.unsent');
    const [isAsking, setIsAsking] = useState(false);

    if (isAsking) {
        return (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span>{t('question')}</span>
                <button type="button" onClick={onDiscard} className="font-medium underline">
                    {t('discard')}
                </button>
                <button type="button" onClick={() => setIsAsking(false)} className="underline">
                    {t('keep')}
                </button>
            </p>
        );
    }

    return (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {isKept && <span>{t('kept')}</span>}
            <button type="button" onClick={() => setIsAsking(true)} className="underline">
                {t('discard')}
            </button>
        </p>
    );
}
