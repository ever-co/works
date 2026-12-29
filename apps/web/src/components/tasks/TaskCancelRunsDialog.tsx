'use client';

import { useTranslations } from 'next-intl';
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
import type { TaskStopRuns, WorkingTaskRun } from '@/lib/api/tasks';
import { useAgentNamesText } from './use-cancelled-task-runs';

/** Asked when somebody cancels a Task an Agent works on. Closing it leaves the Task as it is. */
export function TaskCancelRunsDialog({
    runs,
    onChoose,
    onClose,
}: {
    runs: readonly WorkingTaskRun[];
    onChoose: (stopRuns: TaskStopRuns) => void;
    onClose: () => void;
}) {
    const t = useTranslations('dashboard.tasksPage.cancelRuns');
    const namesOf = useAgentNamesText();

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-md">
                <DialogClose onClose={onClose} />
                <DialogHeader className="mb-0">
                    <DialogTitle className="text-base font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </DialogTitle>
                    <DialogDescription>{t('working', namesOf(runs))}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        data-testid="task-cancel-only"
                        onClick={() => onChoose('waiting')}
                    >
                        {t('taskOnly')}
                    </Button>
                    <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        autoFocus
                        data-testid="task-cancel-and-stop"
                        onClick={() => onChoose('all')}
                    >
                        {t('stopToo')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
