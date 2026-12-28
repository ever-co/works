'use client';

import { useId, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { reassignSchedule } from '@/app/actions/dashboard/schedules';
import { AgentSelect } from '@/components/tasks/AgentSelect';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import type { ScheduleEntry } from '@/lib/api/schedules';
import { answerOrNone, NO_ANSWER_CODE } from './schedule-answer';

/** Hand a recurring Task to another Agent. Archived Agents are not in the list. */
export function ReassignScheduleDialog({
    schedule,
    onClose,
    onChanged,
}: {
    schedule: ScheduleEntry;
    onClose: () => void;
    onChanged?: (updated?: ScheduleEntry) => void;
}) {
    const t = useTranslations('dashboard.schedules.reassignDialog');
    const tSchedules = useTranslations('dashboard.schedules');
    const selectId = useId();
    const [pending, startTransition] = useTransition();
    const [agentId, setAgentId] = useState('');

    const reassign = () =>
        startTransition(async () => {
            const response = await answerOrNone(reassignSchedule(schedule.id, agentId));
            if (!response.ok) {
                if (response.code === NO_ANSWER_CODE) {
                    toast.error(tSchedules('noAnswer'));
                    return;
                }
                const isArchived = response.code === 'AGENT_ARCHIVED';
                toast.error(isArchived ? t('archived') : t('failed'));
                return;
            }
            toast.success(t('done'));
            onChanged?.(response.schedule);
            onClose();
        });

    const onOpenChange = (open: boolean) => {
        const mayClose = !open && !pending;
        if (mayClose) onClose();
    };

    return (
        <Dialog open onOpenChange={onOpenChange}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle className="break-words text-base font-semibold text-text dark:text-text-dark">
                        {t('title', { name: schedule.ownerName })}
                    </DialogTitle>
                    <DialogDescription>{t('body')}</DialogDescription>
                </DialogHeader>
                <div className="mt-3 space-y-1.5" data-testid="schedule-reassign-dialog">
                    {schedule.agentName && (
                        <p className="break-words text-xs text-text-secondary dark:text-text-secondary-dark">
                            {t('current', { agent: schedule.agentName })}
                        </p>
                    )}
                    <label
                        htmlFor={selectId}
                        className="block text-xs font-medium text-text dark:text-text-dark"
                    >
                        {t('label')}
                    </label>
                    <AgentSelect
                        id={selectId}
                        value={agentId}
                        onValueChange={setAgentId}
                        disabled={pending}
                        size="sm"
                        noneLabel={t('choose')}
                        placeholder={t('choose')}
                        testId="schedule-reassign-agent"
                    />
                </div>
                <DialogFooter>
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={pending}
                        onClick={onClose}
                    >
                        {t('cancel')}
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        data-testid="schedule-reassign-confirm"
                        disabled={pending || !agentId}
                        onClick={reassign}
                    >
                        {t('confirm')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
