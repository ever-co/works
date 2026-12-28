'use client';

import type { ReactNode } from 'react';
import { CircleCheck, Circle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { MilestoneRecord, OnboardingMilestoneKey } from '@ever-works/contracts/api';
import { cn } from '@/lib/utils/cn';

const TEXT_BUTTON =
    'cursor-pointer rounded-md px-1.5 py-1 text-xs font-medium text-text-secondary hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-50 dark:text-text-secondary-dark dark:hover:text-text-dark';

interface MilestoneRowProps {
    milestone: OnboardingMilestoneKey;
    record: MilestoneRecord;
    /** The button that leads to this step, or the reason why nothing can be done yet. */
    action: ReactNode;
    /** Replaces the usual line under the title. */
    note?: string;
    isSaving: boolean;
    onSkip: () => void;
    onUndo: () => void;
}

/** AW-20 P2: one of the five steps of the "Get set up" card. */
export function MilestoneRow({
    milestone,
    record,
    action,
    note,
    isSaving,
    onSkip,
    onUndo,
}: MilestoneRowProps) {
    const t = useTranslations('dashboard.getSetUp');
    const titleId = `setup-${milestone}-title`;
    const isDone = record.status === 'done';
    const isSkipped = record.status === 'skipped';
    const isPending = record.status === 'pending';
    const Icon = isDone ? CircleCheck : Circle;

    return (
        <li
            data-testid={`setup-milestone-${milestone}`}
            data-status={record.status}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
        >
            <Icon
                aria-hidden="true"
                className={cn(
                    'h-4 w-4 shrink-0',
                    isDone ? 'text-success' : 'text-text-muted dark:text-text-muted-dark',
                )}
            />
            <div className="min-w-[min(100%,14rem)] flex-1">
                <p
                    id={titleId}
                    className={cn(
                        'text-sm text-text dark:text-text-dark',
                        isPending && 'font-medium',
                        isSkipped && 'text-text-muted line-through dark:text-text-muted-dark',
                    )}
                >
                    {t(`milestones.${milestone}.title`)}
                </p>
                {isPending ? (
                    <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                        {note ?? t(`milestones.${milestone}.sub`)}
                    </p>
                ) : null}
            </div>

            {isDone ? <span className="shrink-0 text-xs text-success">{t('done')}</span> : null}

            {isDone ? null : (
                <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2 ps-7 @xl/main:ps-0">
                    {isSkipped ? <Remark>{t('notForMe')}</Remark> : null}
                    {record.unknown ? <Remark>{t('couldNotCheck')}</Remark> : null}
                    {isPending ? action : null}
                    <button
                        type="button"
                        className={TEXT_BUTTON}
                        aria-describedby={titleId}
                        aria-disabled={isSaving}
                        onClick={isSkipped ? onUndo : onSkip}
                    >
                        {isSkipped ? t('undo') : t('notForMe')}
                    </button>
                </div>
            )}
        </li>
    );
}

function Remark({ children }: { children: ReactNode }) {
    return <span className="text-xs text-text-muted dark:text-text-muted-dark">{children}</span>;
}
