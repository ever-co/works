'use client';

import { useId, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { saveStepAgentsAction } from '@/app/actions/workflows';
import type { SaveStepAgentsActionResult } from '@/app/actions/workflows';
import { AgentSelect } from '@/components/tasks/AgentSelect';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import { cn } from '@/lib/utils/cn';
import {
    stepAgentProblemText,
    type StepAgentChoices,
    type WorkflowAgentStep,
} from './workflow-step-agents';

type Feedback = { tone: 'ok' | 'error'; text: string };
type Refusal = Extract<SaveStepAgentsActionResult, { success: false }>;

/**
 * Who does the steps of a saved workflow that give work to an Agent. A step without an Agent
 * says so and cannot run, so all of them are chosen before they are saved together.
 */
export function WorkflowStepAgents({
    workflowId,
    steps,
}: {
    workflowId: string;
    steps: readonly WorkflowAgentStep[];
}) {
    const t = useTranslations('dashboard.catalogPage.workflows.stepAgents');
    const router = useRouter();
    const headingId = useId();
    /** Only what the person chose here: every other step keeps what is saved, also if that changes. */
    const [choices, setChoices] = useState<StepAgentChoices>({});
    const [feedback, setFeedback] = useState<Feedback | null>(null);
    const [saving, startTransition] = useTransition();

    const agentIdOf = (step: WorkflowAgentStep): string => choices[step.id] ?? step.agentId;
    const changedSteps = steps.filter((step) => agentIdOf(step) !== step.agentId);
    const isComplete = steps.every((step) => agentIdOf(step) !== '');
    const canSave = isComplete && changedSteps.length > 0 && !saving;

    const choose = (stepId: string, agentId: string) => {
        setFeedback(null);
        setChoices((current) => ({ ...current, [stepId]: agentId }));
    };

    const refusalText = (refusal: Refusal): string => {
        const problem = stepAgentProblemText(refusal.code);
        const step = steps.find(({ id }) => id === refusal.stepId);
        if (!problem || !step) return t('saveFailed', { reason: refusal.error });
        return t(problem, { step: step.name });
    };

    const save = () => {
        const changes = Object.fromEntries(changedSteps.map((step) => [step.id, agentIdOf(step)]));
        startTransition(async () => {
            const result = await saveStepAgentsAction(workflowId, changes);
            if (!result.success) {
                setFeedback({ tone: 'error', text: refusalText(result) });
                return;
            }
            setFeedback({ tone: 'ok', text: t('saved') });
            router.refresh();
        });
    };

    return (
        <section
            aria-labelledby={headingId}
            data-testid="workflow-step-agents"
            className="space-y-3 rounded-lg border border-border dark:border-border-dark bg-surface dark:bg-surface-dark p-4"
        >
            <div className="space-y-1">
                <h2 id={headingId} className="text-sm font-semibold">
                    {t('title')}
                </h2>
                <p className="text-xs text-text-muted">{t('hint')}</p>
            </div>
            <ul className="space-y-3">
                {steps.map((step) => (
                    <StepRow
                        key={step.id}
                        step={step}
                        agentId={agentIdOf(step)}
                        disabled={saving}
                        onChoose={(agentId) => choose(step.id, agentId)}
                    />
                ))}
            </ul>
            <div className="flex flex-wrap items-center gap-3">
                <Button
                    type="button"
                    size="sm"
                    data-testid="workflow-step-agents-save"
                    disabled={!canSave}
                    onClick={save}
                >
                    {saving ? t('saving') : t('save')}
                </Button>
                {feedback && (
                    <p
                        dir="auto"
                        role={feedback.tone === 'error' ? 'alert' : 'status'}
                        className={cn(
                            'min-w-0 break-words text-xs',
                            feedback.tone === 'error' ? 'text-danger' : 'text-success',
                        )}
                    >
                        {feedback.text}
                    </p>
                )}
            </div>
        </section>
    );
}

function StepRow({
    step,
    agentId,
    disabled,
    onChoose,
}: {
    step: WorkflowAgentStep;
    agentId: string;
    disabled: boolean;
    onChoose: (agentId: string) => void;
}) {
    const t = useTranslations('dashboard.catalogPage.workflows.stepAgents');
    const selectId = useId();

    return (
        <li className="space-y-1.5">
            <div className="grid gap-1.5 sm:grid-cols-[minmax(0,14rem)_minmax(0,20rem)] sm:items-center sm:gap-3">
                <label
                    htmlFor={selectId}
                    dir="auto"
                    className="min-w-0 break-words text-sm text-text dark:text-text-dark"
                >
                    {step.name}
                </label>
                <AgentSelect
                    id={selectId}
                    value={agentId}
                    onValueChange={onChoose}
                    disabled={disabled}
                    size="sm"
                    noneLabel={t('choose')}
                    placeholder={t('choose')}
                    testId={`workflow-step-agent-${step.id}`}
                />
            </div>
            {!agentId && (
                <p dir="auto" className="break-words text-xs text-warning">
                    {t('notChosen', { step: step.name })}
                </p>
            )}
        </li>
    );
}
