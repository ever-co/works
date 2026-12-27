'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Eye, EyeOff, Loader2, RefreshCw } from 'lucide-react';
import { getTaskWatchStateAction, setTaskWatchAction } from '@/app/actions/task-watch';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { useRouter } from '@/i18n/navigation';
import type { TaskWatchState } from '@/lib/api/task-watch.shared';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';

const BUTTON =
    'inline-flex items-center gap-1 rounded border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50';
const BUTTON_AT_REST =
    'border-border dark:border-border-dark hover:border-primary hover:text-primary';
const BUTTON_WATCHING = 'border-primary/40 bg-primary/10 text-primary hover:border-primary';

/**
 * Watch / Unwatch beside the Task's title (task-tracking spec §5.3), with how many people watch.
 * Watching brings the Task's notices. `initial: null` = the first read failed: the button then
 * offers to read again instead of guessing.
 */
export function TaskWatchButton({
    taskId,
    taskSlug,
    initial,
}: {
    taskId: string;
    taskSlug: string;
    initial: TaskWatchState | null;
}) {
    const t = useTranslations('dashboard.tasksPage.watch');
    const router = useRouter();
    const [state, setState] = useState(initial);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [confirmingLeave, setConfirmingLeave] = useState(false);

    const readAgain = async () => {
        setBusy(true);
        const answer = await getTaskWatchStateAction(taskId).catch(() => null);
        setState(answer);
        setBusy(false);
    };

    const change = async (watching: boolean): Promise<boolean> => {
        setBusy(true);
        setFailed(false);
        const answer = await setTaskWatchAction(taskId, watching).catch(() => null);
        setBusy(false);
        setFailed(answer === null);
        if (answer) setState(answer);
        return answer !== null;
    };

    if (!state) {
        return (
            <button
                type="button"
                disabled={busy}
                onClick={() => void readAgain()}
                data-testid="task-watch-retry"
                className={cn(BUTTON, BUTTON_AT_REST)}
            >
                <RefreshCw className={cn('w-3 h-3 shrink-0', busy && 'animate-spin')} aria-hidden />
                {t('unavailable')}
            </button>
        );
    }

    const { watching, count, unwatchEndsAccess } = state;

    const handleClick = () => {
        if (watching && unwatchEndsAccess) {
            setFailed(false);
            setConfirmingLeave(true);
            return;
        }
        void change(!watching);
    };

    const handleLeave = async () => {
        const left = await change(false);
        if (!left) return;
        // The Task no longer opens for this person.
        router.replace(ROUTES.DASHBOARD_TASKS);
        router.refresh();
    };

    const Icon = watching ? EyeOff : Eye;
    const failedLine = failed && (
        <p
            role="alert"
            data-testid="task-watch-error"
            className="order-last w-0 min-w-full wrap-break-word text-[10px] text-danger"
        >
            {t('saveFailed')}
        </p>
    );

    return (
        <>
            <button
                type="button"
                disabled={busy}
                title={watching ? t('unwatchHint') : t('watchHint')}
                onClick={handleClick}
                data-testid="task-watch-button"
                className={cn(BUTTON, watching ? BUTTON_WATCHING : BUTTON_AT_REST)}
            >
                {busy ? (
                    <Loader2 className="w-3 h-3 shrink-0 animate-spin" aria-hidden />
                ) : (
                    <Icon className="w-3 h-3 shrink-0" aria-hidden />
                )}
                {watching ? t('unwatch') : t('watch')}
                <span
                    aria-label={t('count', { count })}
                    title={t('count', { count })}
                    role="img"
                    data-testid="task-watch-count"
                    className="ms-0.5 tabular-nums opacity-70"
                >
                    {count}
                </span>
            </button>
            {!confirmingLeave && failedLine}

            <Dialog
                open={confirmingLeave}
                onOpenChange={(next) => !busy && setConfirmingLeave(next)}
            >
                <DialogContent className="max-w-md">
                    <DialogClose onClose={() => !busy && setConfirmingLeave(false)} />
                    <DialogHeader className="mb-0">
                        <DialogTitle>{t('leave.title')}</DialogTitle>
                        <DialogDescription>{t('leave.body', { slug: taskSlug })}</DialogDescription>
                    </DialogHeader>
                    {failedLine}
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={() => setConfirmingLeave(false)}
                        >
                            {t('leave.cancel')}
                        </Button>
                        <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            loading={busy}
                            data-testid="task-watch-leave"
                            onClick={() => void handleLeave()}
                        >
                            {t('leave.confirm')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
