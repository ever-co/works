'use client';

import { useState, type ReactNode } from 'react';
import { ListChecks, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
    ONBOARDING_MILESTONES,
    type ChecklistResponse,
    type OnboardingMilestoneKey,
} from '@ever-works/contracts/api';
import {
    dismissChecklist,
    hideChecklist,
    skipMilestone,
    unskipMilestone,
} from '@/app/actions/onboarding/checklist';
import { HomeBlockShell } from '@/components/home/HomeBlockShell';
import { Button } from '@/components/ui/button';
import { buildDecisionsHref } from '@/lib/api/inbox.shared';
import { ROUTES } from '@/lib/constants';
import { MilestoneRow } from './MilestoneRow';
import { RosterSetupDialog } from './RosterSetupDialog';
import {
    isChecklistComplete,
    useSetupChecklist,
    type InitialChecklist,
} from './use-setup-checklist';

/** Where a step is done. "Meet your agents" is done in a dialog on this page. */
const STEP_HREF: Record<Exclude<OnboardingMilestoneKey, 'meetAgents'>, string> = {
    connectProvider: ROUTES.DASHBOARD_SETTINGS_PLUGIN_CATEGORY('ai-provider'),
    shipTask: ROUTES.DASHBOARD_TASK_NEW,
    resolveDecision: buildDecisionsHref({ tab: 'open' }),
    scheduleJob: ROUTES.DASHBOARD_ACTIVITY_SCHEDULES,
};

const NEXT_STEP_BUTTON = { variant: 'primary' } as const;
const LATER_STEP_BUTTON = {
    variant: 'ghost',
    className: 'border border-border/60 dark:border-white/12',
} as const;

interface SetupChecklistCardProps {
    initial: InitialChecklist;
}

/**
 * Home (AW-20 P2): what a new person still has to do, five steps at most. It
 * shows nothing once it is hidden, dismissed or finished for a week, and
 * nothing when the page could not read it.
 */
export function SetupChecklistCard({ initial }: SetupChecklistCardProps) {
    const t = useTranslations('dashboard.getSetUp');
    const [isRosterOpen, setIsRosterOpen] = useState(false);
    const { checklist, loadState, isSaving, change, refresh, retry } = useSetupChecklist(initial);

    const closeRoster = () => {
        setIsRosterOpen(false);
        void refresh();
    };

    const hide = async () => {
        const isHidden = await change(hideChecklist);
        if (isHidden) toast.success(t('hidden'));
    };

    if (loadState !== 'ready') {
        return (
            <HomeBlockShell
                blockId="setup"
                title={t('title')}
                icon={ListChecks}
                state={loadState}
                failedLabel={t('failedLabel')}
                onRetry={retry}
                className="mb-4"
            />
        );
    }
    if (!checklist) return null;

    const isComplete = isChecklistComplete(checklist);
    const nextMilestone = ONBOARDING_MILESTONES.find(
        (milestone) => checklist.milestones[milestone].status === 'pending',
    );
    return (
        <>
            <HomeBlockShell
                blockId="setup"
                title={t('title')}
                icon={ListChecks}
                state="ready"
                failedLabel={t('failedLabel')}
                className="mb-4"
                headerAction={
                    <div className="flex items-center gap-2">
                        <Counter checklist={checklist} isComplete={isComplete} />
                        {isComplete ? null : (
                            <button
                                type="button"
                                aria-label={t('hide')}
                                title={t('hide')}
                                disabled={isSaving}
                                onClick={() => void hide()}
                                className="cursor-pointer rounded-md p-1 text-text-secondary hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50 dark:text-text-secondary-dark dark:hover:text-text-dark"
                            >
                                <X aria-hidden="true" className="h-4 w-4" />
                            </button>
                        )}
                    </div>
                }
            >
                {isComplete ? (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm text-text dark:text-text-dark">
                            {t('completedLine')}
                        </p>
                        <Button
                            size="sm"
                            disabled={isSaving}
                            onClick={() => void change(dismissChecklist)}
                        >
                            {t('dismiss')}
                        </Button>
                    </div>
                ) : (
                    <ul className="divide-y divide-border/40 dark:divide-white/6">
                        {ONBOARDING_MILESTONES.map((milestone) => (
                            <Step
                                key={milestone}
                                milestone={milestone}
                                checklist={checklist}
                                isNext={milestone === nextMilestone}
                                isSaving={isSaving}
                                onOpenRoster={() => setIsRosterOpen(true)}
                                onSkip={() => void change(() => skipMilestone(milestone))}
                                onUndo={() => void change(() => unskipMilestone(milestone))}
                            />
                        ))}
                    </ul>
                )}
            </HomeBlockShell>
            <RosterSetupDialog open={isRosterOpen} onClose={closeRoster} />
        </>
    );
}

interface CounterProps {
    checklist: ChecklistResponse;
    isComplete: boolean;
}

function Counter({ checklist, isComplete }: CounterProps) {
    const t = useTranslations('dashboard.getSetUp');
    const { doneCount: done, applicableCount: total, skippedCount: skipped } = checklist;
    let text = t('counter', { done, total });
    if (skipped > 0) text = t('counterSkipped', { done, total, skipped });
    if (isComplete) text = t('allDone');

    return (
        <span
            aria-live="polite"
            data-testid="setup-counter"
            className="tabular-nums text-text-secondary dark:text-text-secondary-dark"
        >
            {text}
        </span>
    );
}

interface StepProps {
    milestone: OnboardingMilestoneKey;
    checklist: ChecklistResponse;
    /** The first step that is still open: the only one with a filled button. */
    isNext: boolean;
    isSaving: boolean;
    onOpenRoster: () => void;
    onSkip: () => void;
    onUndo: () => void;
}

function Step({ milestone, checklist, isNext, onOpenRoster, ...controls }: StepProps) {
    const t = useTranslations('dashboard.getSetUp');
    const tHome = useTranslations('dashboard.home.needsYou');
    const tRoster = useTranslations('onboarding.rosterStep');
    const { openDecisions, canCreateAgents } = checklist.context;
    const record = checklist.milestones[milestone];
    const label = t(`milestones.${milestone}.action`);
    const look = isNext ? NEXT_STEP_BUTTON : LATER_STEP_BUTTON;

    let action: ReactNode;
    let note: string | undefined;
    if (milestone === 'meetAgents' && canCreateAgents) {
        action = (
            <Button size="sm" {...look} onClick={onOpenRoster}>
                {label}
            </Button>
        );
    } else if (milestone === 'meetAgents') {
        action = <Waiting text={t('waitingOnAdmin')} />;
        note = tRoster('readOnlyNotice');
    } else if (milestone === 'resolveDecision' && openDecisions === 0) {
        action = <Waiting text={tHome('emptyTitle')} />;
    } else {
        action = (
            <Button size="sm" {...look} href={STEP_HREF[milestone]}>
                {label}
            </Button>
        );
    }

    return (
        <MilestoneRow
            milestone={milestone}
            record={record}
            action={action}
            note={note}
            {...controls}
        />
    );
}

function Waiting({ text }: { text: string }) {
    return (
        <span className="text-xs text-text-secondary dark:text-text-secondary-dark">{text}</span>
    );
}
