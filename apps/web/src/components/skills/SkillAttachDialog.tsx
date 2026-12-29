'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    SkillAttachField,
    isAttachTargetComplete,
    type SkillAttachTarget,
} from '@/components/skills/SkillAttachField';
import { useSkillRepair } from '@/components/skills/use-skill-repair';
import type { RepairSkillInput, SkillReadiness } from '@/lib/api/skills';

function attachInput({ targetType, targetId }: SkillAttachTarget): RepairSkillInput {
    const input: RepairSkillInput = { action: 'attach', targetType };
    if (targetType !== 'tenant') input.targetId = targetId.trim();
    return input;
}

/** Chooses where a Skill is attached, on the page the person is on. */
export function SkillAttachDialog({
    skill,
    open,
    onOpenChange,
    onRepaired,
}: {
    skill: { id: string; title: string };
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onRepaired: (readiness: SkillReadiness) => void;
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-md">
                <AttachForm
                    skill={skill}
                    onRepaired={onRepaired}
                    onClose={() => onOpenChange(false)}
                />
            </DialogContent>
        </Dialog>
    );
}

function AttachForm({
    skill,
    onRepaired,
    onClose,
}: {
    skill: { id: string; title: string };
    onRepaired: (readiness: SkillReadiness) => void;
    onClose: () => void;
}) {
    const t = useTranslations('dashboard.skillsPage.repair');
    const tDetail = useTranslations('dashboard.skillsPage.detail');
    const tCapture = useTranslations('dashboard.skillsPage.capture');
    const tReadiness = useTranslations('dashboard.skillsPage.readiness');
    const { isBusy, error, repair } = useSkillRepair(skill.id, { onRepaired });
    const [target, setTarget] = useState<SkillAttachTarget>({ targetType: 'agent', targetId: '' });
    const [isTargetMissing, setIsTargetMissing] = useState(false);

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (isBusy) return;
        const isComplete = isAttachTargetComplete(target);
        setIsTargetMissing(!isComplete);
        if (!isComplete) return;
        const answer = await repair(attachInput(target));
        if (!answer) return;
        toast.success(t('attached', { title: skill.title }));
        onClose();
    };

    const problem = isTargetMissing ? tDetail('targetRequired') : error;

    return (
        <form onSubmit={(event) => void submit(event)} data-testid="skill-attach-dialog">
            <DialogHeader>
                <DialogTitle
                    dir="auto"
                    className="break-words text-sm font-medium text-text dark:text-text-dark"
                >
                    {t('attachTitle', { title: skill.title })}
                </DialogTitle>
                <DialogDescription>{t('attachBody')}</DialogDescription>
            </DialogHeader>
            <SkillAttachField
                id="skill-repair-attach"
                label={tCapture('attachLabel')}
                value={target}
                onChange={setTarget}
            />
            {problem ? (
                <p className="mt-3 text-xs text-danger" role="alert">
                    {problem}
                </p>
            ) : null}
            <DialogFooter>
                <Button variant="secondary" size="sm" onClick={onClose}>
                    {tCapture('cancel')}
                </Button>
                <Button type="submit" size="sm" loading={isBusy} data-testid="skill-attach-submit">
                    {tReadiness('fixAttach')}
                </Button>
            </DialogFooter>
        </form>
    );
}
