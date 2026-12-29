'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ClipboardCheck, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { SkillCaptureStatus } from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import {
    SkillAttachField,
    isAttachTargetComplete,
    type SkillAttachTarget,
} from '@/components/skills/SkillAttachField';
import { captureOutcomeKey } from '@/components/skills/skill-capture-texts';
import { acceptSkillDraftAction, attachSkillAction, deleteSkillAction } from '@/app/actions/skills';
import { Link, useRouter } from '@/i18n/navigation';
import type { Skill } from '@/lib/api/skills';
import { ROUTES } from '@/lib/constants';
import { useSkillCapture } from '@/lib/hooks/use-skill-capture';

type Step = 'read' | 'attach' | 'discard';

const LINE_CLASS = 'text-xs text-text-secondary dark:text-text-secondary-dark';

/** Whether the text of a Skill is there to read; a draft may still be on its way. */
export function isSkillWritten(status: SkillCaptureStatus | null): boolean {
    return status?.state !== 'drafting' && status?.state !== 'none';
}

/**
 * A Skill drafted from a run waits here for a person: read it, then accept it or throw it away.
 * Until then no run uses it.
 */
export function SkillReviewBanner({
    skill,
    isAttached,
    initialStatus,
}: {
    skill: Skill;
    isAttached: boolean;
    initialStatus: SkillCaptureStatus | null;
}) {
    const t = useTranslations('dashboard.skillsPage.capture');
    const tReadiness = useTranslations('dashboard.skillsPage.readiness');
    const router = useRouter();
    const runId = skill.capturedFromRunId ?? null;
    const { status, isWatching, lookAgain } = useSkillCapture(runId, initialStatus);
    const [step, setStep] = useState<Step>('read');
    const [isAccepted, setIsAccepted] = useState(false);

    const isWritten = isSkillWritten(status);
    const wasWritten = isSkillWritten(initialStatus);

    // The page was opened while the text was on its way, and now it is there.
    useEffect(() => {
        if (isWritten && !wasWritten) router.refresh();
    }, [isWritten, wasWritten, router]);

    // The page is read again after this, and until then nobody should be asked a second time.
    if (isAccepted) return null;

    if (!isWritten) {
        const isDrafting = status?.state === 'drafting';
        const outcomeKey = captureOutcomeKey(status?.lastOutcome) ?? 'outcomeFailed';
        const titleKey = isDrafting ? 'writingTitle' : outcomeKey;
        return (
            <BannerFrame title={t(titleKey)}>
                {isDrafting ? (
                    <WritingLine isWatching={isWatching} onLookAgain={lookAgain} />
                ) : null}
                {runId ? (
                    <Link
                        href={ROUTES.DASHBOARD_AGENT_SESSION(runId)}
                        className="inline-block text-xs text-primary underline-offset-2 hover:underline"
                    >
                        {tReadiness('openRun')}
                    </Link>
                ) : null}
            </BannerFrame>
        );
    }

    return (
        <BannerFrame title={tReadiness('reviewTitle')}>
            <p className={LINE_CLASS}>{t('reviewBody')}</p>
            {step === 'read' ? (
                <ReadStep
                    skillId={skill.id}
                    isAttached={isAttached}
                    onAccepted={() => setIsAccepted(true)}
                    onAttach={() => setStep('attach')}
                    onDiscard={() => setStep('discard')}
                />
            ) : null}
            {step === 'attach' ? (
                <AttachStep
                    skillId={skill.id}
                    onAccepted={() => setIsAccepted(true)}
                    onBack={() => setStep('read')}
                />
            ) : null}
            {step === 'discard' ? (
                <DiscardStep skillId={skill.id} onBack={() => setStep('read')} />
            ) : null}
        </BannerFrame>
    );
}

function BannerFrame({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section
            className="space-y-3 rounded-xl border border-warning/30 bg-warning/5 p-5"
            aria-labelledby="skill-review-title"
            data-testid="skill-review-banner"
        >
            <h2
                id="skill-review-title"
                className="flex items-center gap-2 text-sm font-medium text-text dark:text-text-dark"
                aria-live="polite"
            >
                <ClipboardCheck className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                {title}
            </h2>
            {children}
        </section>
    );
}

function WritingLine({
    isWatching,
    onLookAgain,
}: {
    isWatching: boolean;
    onLookAgain: () => void;
}) {
    const t = useTranslations('dashboard.skillsPage.capture');
    if (isWatching) {
        return (
            <p className={`flex items-center gap-1.5 ${LINE_CLASS}`} aria-live="polite">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                {t('writingBody')}
            </p>
        );
    }
    return (
        <div className="flex flex-wrap items-center gap-2">
            <p className={LINE_CLASS}>{t('draftingSlow')}</p>
            <Button size="sm" variant="ghost" onClick={onLookAgain}>
                {t('lookAgain')}
            </Button>
        </div>
    );
}

/** Accepts the draft; answers with the text of what went wrong, or null when it is done. */
function useAccept(skillId: string, onAccepted: () => void) {
    const t = useTranslations('dashboard.skillsPage.capture');
    const router = useRouter();
    return async (): Promise<string | null> => {
        const result = await acceptSkillDraftAction(skillId);
        if (!result.success) return t('stillDrafting');
        toast.success(t('accepted'));
        onAccepted();
        router.refresh();
        return null;
    };
}

function ReadStep({
    skillId,
    isAttached,
    onAccepted,
    onAttach,
    onDiscard,
}: {
    skillId: string;
    isAttached: boolean;
    onAccepted: () => void;
    onAttach: () => void;
    onDiscard: () => void;
}) {
    const t = useTranslations('dashboard.skillsPage.capture');
    const accept = useAccept(skillId, onAccepted);
    const { isBusy, error, run } = useStep(t('acceptFailed'));

    const onAccept = () => {
        if (!isAttached) {
            onAttach();
            return;
        }
        void run(accept);
    };

    return (
        <>
            <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={onAccept} loading={isBusy} data-testid="skill-accept">
                    {t('accept')}
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    onClick={onDiscard}
                    disabled={isBusy}
                    className="text-danger dark:text-danger"
                    data-testid="skill-discard"
                >
                    {t('discard')}
                </Button>
            </div>
            <StepError text={error} />
        </>
    );
}

/** Nothing uses the Skill yet, so accepting it alone would change nothing for any run. */
function AttachStep({
    skillId,
    onAccepted,
    onBack,
}: {
    skillId: string;
    onAccepted: () => void;
    onBack: () => void;
}) {
    const t = useTranslations('dashboard.skillsPage.capture');
    const tDetail = useTranslations('dashboard.skillsPage.detail');
    const accept = useAccept(skillId, onAccepted);
    const { isBusy, error, run } = useStep(t('acceptFailed'));
    const [target, setTarget] = useState<SkillAttachTarget>({
        targetType: 'agent',
        targetId: '',
    });
    const attachedTo = useRef<SkillAttachTarget | null>(null);

    const attach = async () => {
        // Attached a moment ago, and only the accepting failed: not a second time.
        if (attachedTo.current === target) return;
        const isWorkspace = target.targetType === 'tenant';
        // Attached there already is what the person asks for, so accepting goes on.
        await attachSkillAction(skillId, {
            targetType: target.targetType,
            targetId: isWorkspace ? null : target.targetId.trim(),
        });
        attachedTo.current = target;
    };

    const attachAndAccept = async () => {
        if (!isAttachTargetComplete(target)) return tDetail('targetRequired');
        await attach();
        return accept();
    };

    return (
        <>
            <p className={LINE_CLASS}>{t('acceptUnattached')}</p>
            <div className="max-w-md">
                <SkillAttachField
                    id="skill-accept-attach"
                    label={t('attachLabel')}
                    value={target}
                    onChange={setTarget}
                />
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <Button
                    size="sm"
                    onClick={() => void run(attachAndAccept)}
                    disabled={isBusy}
                    data-testid="skill-attach-accept"
                >
                    {t('attachAndAccept')}
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void run(accept)}
                    disabled={isBusy}
                    data-testid="skill-accept-without"
                >
                    {t('acceptWithout')}
                </Button>
                <Button size="sm" variant="ghost" onClick={onBack} disabled={isBusy}>
                    {t('cancel')}
                </Button>
            </div>
            <StepError text={error} />
        </>
    );
}

function DiscardStep({ skillId, onBack }: { skillId: string; onBack: () => void }) {
    const t = useTranslations('dashboard.skillsPage.capture');
    const router = useRouter();
    const { isBusy, error, run } = useStep(t('discardFailed'));

    const discard = async () => {
        await deleteSkillAction(skillId);
        router.push(ROUTES.DASHBOARD_AGENTS_SKILLS);
        return null;
    };

    return (
        <>
            <p className={LINE_CLASS}>{t('discardQuestion')}</p>
            <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="ghost" onClick={onBack} disabled={isBusy}>
                    {t('keep')}
                </Button>
                <Button
                    size="sm"
                    variant="danger"
                    onClick={() => void run(discard)}
                    loading={isBusy}
                    data-testid="skill-discard-confirm"
                >
                    {t('discardConfirm')}
                </Button>
            </div>
            <StepError text={error} />
        </>
    );
}

function StepError({ text }: { text: string | null }) {
    if (!text) return null;
    return (
        <p className="text-xs text-danger" role="alert">
            {text}
        </p>
    );
}

/** One action at a time. A step answers with the reason it stopped, or null when it is done. */
function useStep(failedText: string) {
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const run = async (step: () => Promise<string | null>) => {
        setError(null);
        setIsBusy(true);
        try {
            const reason = await step();
            setError(reason);
        } catch {
            setError(failedText);
        } finally {
            setIsBusy(false);
        }
    };

    return { isBusy, error, run };
}
