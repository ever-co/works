'use client';

import { useId } from 'react';
import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { AgentSelect } from '@/components/tasks/AgentSelect';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import type { AgentPickerOption } from '@/lib/api/agents.shared';
import type { TaskTemplateStepRefusal } from '@/lib/api/task-templates.shared';
import {
    problemAfterTry,
    stepPromptProblem,
    stepTitleProblem,
    type NumberedStep,
    type StepMove,
    type WorkflowStepDraft,
} from '@/lib/tasks/workflow-template-draft.shared';
import { StartsAfterField } from './StartsAfterField';
import { useFieldProblemText } from './use-field-problem-text';

export interface WorkflowStepCardProps {
    step: WorkflowStepDraft;
    number: number;
    total: number;
    startsAfterChoices: NumberedStep[];
    agents: AgentPickerOption[];
    disabled: boolean;
    canDuplicate: boolean;
    /** Off until the first try to save, so an empty new step is not red from the start. */
    showsProblems: boolean;
    /** What the API refused in this step at the last save. */
    refusal: TaskTemplateStepRefusal | null;
    focusTitle: boolean;
    onChange: (patch: Partial<WorkflowStepDraft>) => void;
    onMove: (move: StepMove) => void;
    onDuplicate: () => void;
    onRemove: () => void;
}

const REFUSAL_TEXT_KEYS = {
    agent: 'errors.agentGone',
    work: 'errors.workGone',
    repositories: 'errors.repositoryRefused',
} as const;

const noteText = 'text-xs text-text-muted dark:text-text-muted-dark';

export function WorkflowStepCard({
    step,
    number,
    total,
    startsAfterChoices,
    agents,
    disabled,
    canDuplicate,
    showsProblems,
    refusal,
    focusTitle,
    onChange,
    onMove,
    onDuplicate,
    onRemove,
}: WorkflowStepCardProps) {
    const t = useTranslations('dashboard.workflowEditor');
    const problemText = useFieldProblemText();
    const agentFieldId = useId();

    const titleProblem = problemAfterTry(showsProblems, stepTitleProblem(step));
    const promptProblem = stepPromptProblem(step);
    const extraRepositories = step.extraRepos ?? [];
    const isFirst = number === 1;
    const isLast = number === total;

    return (
        <li
            data-testid="workflow-step"
            className="space-y-4 rounded-xl border border-border/60 bg-card p-4 dark:border-border-dark/60 dark:bg-card-primary-dark"
        >
            <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-text dark:text-text-dark">
                    {t('step', { number })}
                </h3>
                <div className="flex shrink-0 items-center">
                    <Button
                        variant="ghost"
                        size="icon"
                        disabled={disabled || isFirst}
                        aria-label={t('moveUp', { number })}
                        onClick={() => onMove('up')}
                    >
                        <ArrowUp className="size-4" aria-hidden />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        disabled={disabled || isLast}
                        aria-label={t('moveDown', { number })}
                        onClick={() => onMove('down')}
                    >
                        <ArrowDown className="size-4" aria-hidden />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        disabled={disabled || !canDuplicate}
                        aria-label={t('duplicate', { number })}
                        onClick={onDuplicate}
                    >
                        <Copy className="size-4" aria-hidden />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="text-danger"
                        disabled={disabled || total === 1}
                        aria-label={t('remove', { number })}
                        onClick={onRemove}
                    >
                        <Trash2 className="size-4" aria-hidden />
                    </Button>
                </div>
            </div>

            <Input
                label={t('stepTitle')}
                dir="auto"
                value={step.title}
                onChange={(event) => onChange({ title: event.target.value })}
                placeholder={t('stepTitlePlaceholder')}
                disabled={disabled}
                autoFocus={focusTitle}
                error={problemText(titleProblem, t('errors.stepTitleMissing'))}
                aria-invalid={titleProblem !== null}
                data-testid="workflow-step-title"
            />
            <Textarea
                label={t('instructions')}
                dir="auto"
                rows={3}
                className="resize-y"
                value={step.prompt}
                onChange={(event) => onChange({ prompt: event.target.value })}
                placeholder={t('instructionsPlaceholder')}
                disabled={disabled}
                error={problemText(promptProblem, '')}
                aria-invalid={promptProblem !== null}
                data-testid="workflow-step-instructions"
            />

            <div className="grid grid-cols-1 gap-4 @lg/main:grid-cols-2">
                <div>
                    <label
                        htmlFor={agentFieldId}
                        className="mb-1 block text-xs font-medium text-text dark:text-text-dark"
                    >
                        {t('agent')}
                    </label>
                    <AgentSelect
                        id={agentFieldId}
                        value={step.agentId}
                        onValueChange={(agentId) => onChange({ agentId })}
                        disabled={disabled}
                        noneLabel={t('noAgent')}
                        preloadedAgents={agents}
                        testId="workflow-step-agent"
                    />
                    {step.agentTemplateSlug && (
                        <p className={`mt-1 ${noteText}`}>
                            {t('suggestedAgent', { name: step.agentTemplateSlug })}
                        </p>
                    )}
                </div>
                <StartsAfterField
                    choices={startsAfterChoices}
                    chosen={step.startsAfter}
                    disabled={disabled}
                    onChange={(startsAfter) => onChange({ startsAfter })}
                />
            </div>

            <Switch
                className="mt-0"
                label={t('needsApproval')}
                checked={step.requiresApproval}
                disabled={disabled}
                onChange={(requiresApproval) => onChange({ requiresApproval })}
                data-testid="workflow-step-approval"
            />

            {step.workId && (
                <div className="flex flex-wrap items-center gap-x-2">
                    <p className={noteText}>{t('ownWork')}</p>
                    <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        onClick={() => onChange({ workId: null })}
                    >
                        {t('useTaskWork')}
                    </Button>
                </div>
            )}
            {extraRepositories.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-2">
                    <p className={noteText}>
                        {t('moreRepositories', { count: extraRepositories.length })}
                    </p>
                    <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        onClick={() => onChange({ extraRepos: null })}
                    >
                        {t('removeRepositories')}
                    </Button>
                </div>
            )}
            {refusal && (
                <p role="alert" className="text-sm text-danger" data-testid="workflow-step-refusal">
                    {t(REFUSAL_TEXT_KEYS[refusal])}
                </p>
            )}
        </li>
    );
}
