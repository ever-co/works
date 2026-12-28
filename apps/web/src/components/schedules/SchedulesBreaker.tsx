'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { ScheduleBulkPauseResult } from '@/lib/api/schedules';
import type { PausableAgent } from './pause-everything.shared';
import { PausedTogetherNotice } from './PausedTogetherNotice';
import { PauseEverythingDialog } from './PauseEverythingDialog';
import { usePausedTogether } from './use-paused-together';

/** The question before everything is paused, and the way back afterwards. */
export function SchedulesBreaker({
    asking,
    onCloseQuestion,
    onChanged,
    onShowPaused,
}: {
    /** Whose schedules the person is asked about: one Agent's or all. Null while nobody asked. */
    asking: { agent: PausableAgent | null } | null;
    onCloseQuestion: () => void;
    onChanged: () => void;
    onShowPaused: () => void;
}) {
    const t = useTranslations('dashboard.schedules.pauseAll');
    const { paused, show, close, endUndo } = usePausedTogether();

    const onPaused = (result: ScheduleBulkPauseResult) => {
        const { pausedCount, skipped } = result;
        onChanged();
        if (pausedCount === 0) {
            toast.error(t('failed'));
            return;
        }
        const sentences = [t('done', { count: pausedCount })];
        if (skipped > 0) sentences.push(t('doneLeftOut', { count: skipped }));
        toast.success(sentences.join(' '));
        show(result);
    };

    const onUndone = () => {
        close();
        onChanged();
    };

    return (
        <>
            {paused && (
                <PausedTogetherNotice
                    paused={paused}
                    onUndone={onUndone}
                    onUndoOver={endUndo}
                    onShowPaused={onShowPaused}
                    onClose={close}
                />
            )}
            {asking && (
                <PauseEverythingDialog
                    agent={asking.agent}
                    onClose={onCloseQuestion}
                    onPaused={onPaused}
                />
            )}
        </>
    );
}
