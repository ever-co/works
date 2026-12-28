'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Bot, Wrench } from 'lucide-react';
import {
    canDelegateSkillRepair,
    type SkillCardState,
    type SkillOpenRepair,
    type SkillReadinessDetail,
} from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import { SkillAttachDialog } from '@/components/skills/SkillAttachDialog';
import { SkillOpenRepairNote } from '@/components/skills/SkillOpenRepairNote';
import { SkillRepairDialog } from '@/components/skills/SkillRepairDialog';
import type { SkillReadiness } from '@/lib/api/skills';
import { isSkillUnattached } from '@/lib/skill-readiness';
import { cn } from '@/lib/utils/cn';

type OpenDialog = 'repair' | 'attach' | null;

/** States whose repair needs a choice. The others are repaired by the one action of their badge. */
const STATES_FIXED_IN_A_DIALOG: readonly SkillCardState[] = [
    'needs_setup',
    'missing_requirements',
    'blocked_by_access',
];

/**
 * The repair buttons under a readiness badge, the same on a card and on the page of a Skill.
 * While an Agent repairs the Skill, they give way to a link to its Task.
 */
export function SkillRepairActions({
    skill,
    state,
    detail,
    openRepair,
    onRepaired,
    onAlreadyOpen,
    className,
}: {
    skill: { id: string; title: string };
    state: SkillCardState;
    detail: SkillReadinessDetail | null;
    openRepair: SkillOpenRepair | null;
    onRepaired: (readiness: SkillReadiness) => void;
    onAlreadyOpen: (openRepair: SkillOpenRepair) => void;
    className?: string;
}) {
    const t = useTranslations('dashboard.skillsPage.repair');
    const [openDialog, setOpenDialog] = useState<OpenDialog>(null);

    const isFixedInDialog = STATES_FIXED_IN_A_DIALOG.includes(state);
    const isDelegable = canDelegateSkillRepair(state);
    const hasButtons = !openRepair && isDelegable;
    const hasNote = openRepair !== null && state !== 'ready';
    if (!hasButtons && !hasNote && !openDialog) return null;

    const fixHere = () => setOpenDialog(isSkillUnattached(state, detail) ? 'attach' : 'repair');
    const onDialogChange = (dialog: OpenDialog) => (isOpen: boolean) =>
        setOpenDialog(isOpen ? dialog : null);

    return (
        <div className={cn('empty:hidden', className)}>
            {openRepair && hasNote ? <SkillOpenRepairNote openRepair={openRepair} /> : null}
            {hasButtons ? (
                <div className="flex flex-wrap items-center gap-2">
                    {isFixedInDialog ? (
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={fixHere}
                            data-testid="skill-repair-here"
                        >
                            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                            {t('fixHere')}
                        </Button>
                    ) : null}
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setOpenDialog('repair')}
                        className="h-auto min-h-8 max-w-full whitespace-normal text-start"
                        data-testid="skill-repair-ask"
                    >
                        <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('ask')}
                    </Button>
                </div>
            ) : null}
            <SkillRepairDialog
                skill={skill}
                state={state}
                detail={detail}
                open={openDialog === 'repair'}
                onOpenChange={onDialogChange('repair')}
                onAttach={() => setOpenDialog('attach')}
                onRepaired={onRepaired}
                onAlreadyOpen={onAlreadyOpen}
            />
            <SkillAttachDialog
                skill={skill}
                open={openDialog === 'attach'}
                onOpenChange={onDialogChange('attach')}
                onRepaired={onRepaired}
            />
        </div>
    );
}
