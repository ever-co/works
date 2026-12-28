'use client';

import { useId, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { pauseAllSchedules } from '@/app/actions/dashboard/schedules';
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
import { Input } from '@/components/ui/input';
import type { ScheduleBulkPauseResult, SchedulePausePreview } from '@/lib/api/schedules';
import {
    breakerScopeOf,
    isPauseWordTyped,
    PAUSE_EVERYTHING_WORD,
    type PausableAgent,
} from './pause-everything.shared';
import { PausePreviewText } from './PausePreviewText';
import { answerOrNone, NO_ANSWER_CODE } from './schedule-answer';
import { usePausePreview } from './use-pause-preview';

/** The question was answered with old numbers: count again instead of telling a failure. */
const COUNT_AGAIN_CODES = new Set(['SCHEDULE_SCOPE_TOO_LARGE', 'SCHEDULE_NOTHING_TO_PAUSE']);

/**
 * Asks before every schedule of the workspace, or of one Agent, is paused: how many, what that
 * means and which runs go on. The workspace asks for a typed word, one Agent for one click.
 */
export function PauseEverythingDialog({
    agent,
    onClose,
    onPaused,
}: {
    /** One Agent, or null for the whole workspace. */
    agent: PausableAgent | null;
    onClose: () => void;
    onPaused: (paused: ScheduleBulkPauseResult) => void;
}) {
    const t = useTranslations('dashboard.schedules.pauseAll');
    const tSchedules = useTranslations('dashboard.schedules');
    const wordId = useId();
    const [pending, startTransition] = useTransition();
    /** Chosen here when the workspace has too many schedules for one pause. */
    const [chosenAgentId, setChosenAgentId] = useState('');
    const [typed, setTyped] = useState('');
    const agentId = agent?.id ?? (chosenAgentId || null);
    const { preview, hasFailed, countAgain } = usePausePreview(agentId);

    const agentName = agent?.name ?? preview?.agentName ?? null;
    const isWorkspace = agentId === null;
    const isConfirmed = !isWorkspace || isPauseWordTyped(typed);
    const isPausable = coversSchedules(preview);
    const mayPause = isPausable && isConfirmed && !pending;
    /** Stays after the choice, so a person who took the wrong Agent can take another. */
    const offersAgents = agent === null && (chosenAgentId !== '' || preview?.tooMany === true);

    const pause = () =>
        startTransition(async () => {
            const scope = breakerScopeOf(agentId);
            const response = await answerOrNone(pauseAllSchedules(scope, confirmationFor(agentId)));
            if (response.ok) {
                onPaused(response.paused);
                onClose();
                return;
            }
            if (response.code === NO_ANSWER_CODE) {
                toast.error(tSchedules('noAnswer'));
                return;
            }
            if (COUNT_AGAIN_CODES.has(response.code)) {
                await countAgain();
                return;
            }
            toast.error(refusalText(t, response.code));
        });

    const onOpenChange = (open: boolean) => {
        const mayClose = !open && !pending;
        if (mayClose) onClose();
    };

    return (
        <Dialog open onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle className="break-words text-base font-semibold text-text dark:text-text-dark">
                        {titleText(t, isWorkspace, agentName)}
                    </DialogTitle>
                    <DialogDescription className="text-xs text-text-secondary dark:text-text-secondary-dark">
                        {t('nothingDeleted')}
                    </DialogDescription>
                </DialogHeader>

                <form
                    className="mt-3 space-y-3"
                    data-testid="schedules-pause-all-dialog"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (mayPause) pause();
                    }}
                >
                    <PausePreviewText
                        preview={preview}
                        agentId={agentId}
                        hasFailed={hasFailed}
                        onRetry={() => void countAgain()}
                    />

                    {offersAgents && (
                        <AgentSelect
                            value={chosenAgentId}
                            onValueChange={setChosenAgentId}
                            disabled={pending}
                            size="sm"
                            noneLabel={t('chooseAgent')}
                            placeholder={t('chooseAgent')}
                            testId="schedules-pause-all-agent"
                        />
                    )}

                    {isPausable && isWorkspace && (
                        <div className="space-y-1.5">
                            <label
                                htmlFor={wordId}
                                className="block text-xs font-medium text-text dark:text-text-dark"
                            >
                                {t('typeWord', { word: PAUSE_EVERYTHING_WORD })}
                            </label>
                            <Input
                                id={wordId}
                                value={typed}
                                onChange={(event) => setTyped(event.target.value)}
                                autoComplete="off"
                                autoCapitalize="characters"
                                spellCheck={false}
                                disabled={pending}
                                data-testid="schedules-pause-all-word"
                            />
                        </div>
                    )}

                    <DialogFooter>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={pending}
                            onClick={onClose}
                        >
                            {t('cancel')}
                        </Button>
                        <Button
                            type="submit"
                            variant="danger"
                            size="sm"
                            loading={pending}
                            disabled={!mayPause}
                            data-testid="schedules-pause-all-confirm"
                        >
                            {confirmText(t, preview)}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

type Translate = ReturnType<typeof useTranslations<'dashboard.schedules.pauseAll'>>;

function coversSchedules(preview: SchedulePausePreview | null): preview is SchedulePausePreview {
    if (!preview || preview.tooMany) return false;
    return preview.count > 0;
}

function confirmText(t: Translate, preview: SchedulePausePreview | null): string {
    if (coversSchedules(preview)) return t('confirm', { count: preview.count });
    return t('confirmWaiting');
}

function confirmationFor(agentId: string | null): string | undefined {
    if (agentId) return undefined;
    return PAUSE_EVERYTHING_WORD;
}

function refusalText(t: Translate, code: string): string {
    if (code === 'RATE_LIMITED') return t('rateLimited');
    return t('failed');
}

function titleText(t: Translate, isWorkspace: boolean, agentName: string | null): string {
    if (isWorkspace) return t('title');
    if (agentName) return t('titleOfAgent', { agent: agentName });
    return t('titleOfUnnamedAgent');
}
