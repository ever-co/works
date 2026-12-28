'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Sparkles } from 'lucide-react';
import {
    SKILL_CAPTURE_EMPHASIS_MAX_CHARS,
    SKILL_CAPTURE_TITLE_MAX_CHARS,
    type SkillCaptureStatus,
} from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
    SkillAttachField,
    isAttachTargetComplete,
    type SkillAttachTarget,
} from '@/components/skills/SkillAttachField';
import { captureSkillFromRunAction, type SkillCaptureRefusal } from '@/app/actions/skills';
import type { CaptureSkillInput } from '@/lib/api/skills';

const REFUSAL_KEYS = {
    runNotCompleted: 'unavailableFailed',
    tooMany: 'tooMany',
} as const satisfies Record<SkillCaptureRefusal, string>;

function inputOf(
    runId: string,
    target: SkillAttachTarget,
    title: string,
    emphasis: string,
): CaptureSkillInput {
    const input: CaptureSkillInput = { runId, ownerType: target.targetType };
    if (target.targetType !== 'tenant') input.ownerId = target.targetId.trim();
    if (title.trim()) input.title = title.trim();
    if (emphasis.trim()) input.emphasis = emphasis.trim();
    return input;
}

/** The small form behind "Save this as a Skill". Everything in it has a default. */
export function SkillCaptureDialog({
    runId,
    agent,
    open,
    onOpenChange,
    onStarted,
}: {
    runId: string;
    agent: { id: string; name: string };
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onStarted: (status: SkillCaptureStatus) => void;
}) {
    const t = useTranslations('dashboard.skillsPage.capture');
    const tDetail = useTranslations('dashboard.skillsPage.detail');
    const [target, setTarget] = useState<SkillAttachTarget>({
        targetType: 'agent',
        targetId: agent.id,
    });
    const [title, setTitle] = useState('');
    const [emphasis, setEmphasis] = useState('');
    const [isStarting, setIsStarting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const start = async () => {
        const result = await captureSkillFromRunAction(inputOf(runId, target, title, emphasis));
        if (!result.success) {
            setError(t(REFUSAL_KEYS[result.reason]));
            return;
        }
        onStarted(result.status);
        onOpenChange(false);
    };

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (isStarting) return;
        if (!isAttachTargetComplete(target)) {
            setError(tDetail('targetRequired'));
            return;
        }
        setError(null);
        setIsStarting(true);
        try {
            await start();
        } catch {
            setError(t('startFailed'));
        } finally {
            setIsStarting(false);
        }
    };

    // Escape and a click outside end here too: what was typed stays until the answer is there.
    const requestClose = (next: boolean) => {
        if (isStarting) return;
        onOpenChange(next);
    };

    return (
        <Dialog open={open} onOpenChange={requestClose}>
            <DialogContent className="max-w-md">
                <form onSubmit={(event) => void submit(event)} data-testid="skill-capture-dialog">
                    <DialogHeader>
                        <div className="flex items-start gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-success/20 bg-success/10">
                                <Sparkles className="h-4 w-4 text-success" aria-hidden="true" />
                            </div>
                            <div className="min-w-0">
                                <DialogTitle className="text-sm font-medium text-text dark:text-text-dark">
                                    {t('action')}
                                </DialogTitle>
                                <DialogDescription>
                                    {t('dialogBody', { agentName: agent.name })}
                                </DialogDescription>
                            </div>
                        </div>
                    </DialogHeader>
                    <div className="space-y-3">
                        <SkillAttachField
                            id="skill-capture-attach"
                            label={t('attachLabel')}
                            value={target}
                            onChange={setTarget}
                            thisAgent={agent}
                        />
                        <Input
                            id="skill-capture-title"
                            variant="form"
                            label={t('titleLabel')}
                            type="text"
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            placeholder={t('titlePlaceholder')}
                            maxLength={SKILL_CAPTURE_TITLE_MAX_CHARS}
                            className="h-8 px-2.5 text-xs"
                        />
                        <Input
                            id="skill-capture-emphasis"
                            variant="form"
                            label={t('emphasisLabel')}
                            type="text"
                            value={emphasis}
                            onChange={(event) => setEmphasis(event.target.value)}
                            placeholder={t('emphasisPlaceholder')}
                            maxLength={SKILL_CAPTURE_EMPHASIS_MAX_CHARS}
                            className="h-8 px-2.5 text-xs"
                        />
                    </div>
                    {error ? (
                        <p className="mt-3 text-xs text-danger" role="alert">
                            {error}
                        </p>
                    ) : null}
                    <DialogFooter>
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => onOpenChange(false)}
                            disabled={isStarting}
                        >
                            {t('cancel')}
                        </Button>
                        <Button
                            type="submit"
                            size="sm"
                            loading={isStarting}
                            data-testid="skill-capture-submit"
                        >
                            {t('submit')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
