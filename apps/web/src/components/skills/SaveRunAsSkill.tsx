'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Sparkles } from 'lucide-react';
import type { SkillCaptureStatus } from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import { SkillCaptureDialog } from '@/components/skills/SkillCaptureDialog';
import { captureOutcomeKey } from '@/components/skills/skill-capture-texts';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import type { AgentRunSessionStatus } from '@/lib/api/agents.shared';
import { useSkillCapture } from '@/lib/hooks/use-skill-capture';

const NOTE_CLASS = 'text-[11px] text-text-muted dark:text-text-muted-dark';

/** Why a run can't be saved, or null when it can. */
function unavailableKeyOf(status: AgentRunSessionStatus) {
    if (status === 'completed') return null;
    const isStillOpen = status === 'queued' || status === 'running';
    if (isStillOpen) return 'unavailableOpen';
    return 'unavailableFailed';
}

/**
 * The run page's way to keep a good run: ask for a draft, wait for it, and once it is there open
 * the Skill to read it. One run gives one Skill, so the action turns into a link to that one.
 */
export function SaveRunAsSkill({
    runId,
    runStatus,
    agent,
    initialStatus,
}: {
    runId: string;
    runStatus: AgentRunSessionStatus;
    agent: { id: string; name: string };
    initialStatus: SkillCaptureStatus | null;
}) {
    const t = useTranslations('dashboard.skillsPage.capture');
    const { status, isWatching, follow, lookAgain } = useSkillCapture(runId, initialStatus);
    const [isAsking, setIsAsking] = useState(false);

    const state = status?.state ?? 'none';
    const isSkillThere = state === 'needs_review' || state === 'accepted';

    if (isSkillThere && status?.skillId) {
        return (
            <SaveRow>
                <Button asChild size="sm" variant="secondary" className="gap-1.5">
                    <Link
                        href={ROUTES.DASHBOARD_SKILL(status.skillId)}
                        data-testid="run-skill-open"
                    >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('view')}
                    </Link>
                </Button>
            </SaveRow>
        );
    }

    if (state === 'drafting') {
        return (
            <SaveRow>
                {isWatching ? <DraftingNote /> : <SlowNote onLookAgain={lookAgain} />}
            </SaveRow>
        );
    }

    const unavailableKey = unavailableKeyOf(runStatus);
    const outcomeKey = captureOutcomeKey(status?.lastOutcome);
    const noteKey = unavailableKey ?? outcomeKey;

    return (
        <SaveRow>
            <Button
                size="sm"
                variant="secondary"
                onClick={() => setIsAsking(true)}
                disabled={unavailableKey !== null}
                aria-describedby={noteKey ? 'run-skill-note' : undefined}
                className="gap-1.5"
                data-testid="run-skill-save"
            >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {t('action')}
            </Button>
            {noteKey ? (
                <span id="run-skill-note" className={NOTE_CLASS} data-testid="run-skill-note">
                    {t(noteKey)}
                </span>
            ) : null}
            <SkillCaptureDialog
                runId={runId}
                agent={agent}
                open={isAsking}
                onOpenChange={setIsAsking}
                onStarted={follow}
            />
        </SaveRow>
    );
}

function SaveRow({ children }: { children: React.ReactNode }) {
    return (
        <div
            className="flex flex-wrap items-center gap-2"
            aria-live="polite"
            data-testid="run-skill"
        >
            {children}
        </div>
    );
}

function DraftingNote() {
    const t = useTranslations('dashboard.skillsPage.capture');
    return (
        <span
            className={`inline-flex items-center gap-1.5 ${NOTE_CLASS}`}
            data-testid="run-skill-drafting"
        >
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            {t('drafting')}
        </span>
    );
}

function SlowNote({ onLookAgain }: { onLookAgain: () => void }) {
    const t = useTranslations('dashboard.skillsPage.capture');
    return (
        <>
            <span className={NOTE_CLASS}>{t('draftingSlow')}</span>
            <Button size="sm" variant="ghost" onClick={onLookAgain}>
                {t('lookAgain')}
            </Button>
        </>
    );
}
