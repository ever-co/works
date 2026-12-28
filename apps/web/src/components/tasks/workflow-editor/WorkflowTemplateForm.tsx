'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { Plus, Workflow } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { createTaskTemplateAction, updateTaskTemplateAction } from '@/app/actions/task-templates';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TextArrow } from '@/components/ui/text-arrow';
import { Textarea } from '@/components/ui/textarea';
import { Link, useRouter } from '@/i18n/navigation';
import type { AgentPickerOption } from '@/lib/api/agents.shared';
import {
    TASK_TEMPLATE_LABEL_MAX_LENGTH,
    TASK_TEMPLATE_MAX_STEPS,
    type SaveTaskTemplateInput,
    type SaveTaskTemplateResult,
    type TaskTemplateRow,
    type TaskTemplateStepRefusal,
} from '@/lib/api/task-templates.shared';
import { ROUTES } from '@/lib/constants';
import {
    addStep,
    duplicateStep,
    firstWorkflowSteps,
    hasTooLongLabel,
    moveStep,
    problemAfterTry,
    removeStep,
    stepPromptProblem,
    stepTitleProblem,
    stepsToStartAfter,
    workflowDescription,
    workflowDescriptionProblem,
    workflowLabels,
    workflowNameProblem,
    workflowStepInputs,
    workflowStepsOf,
    type WorkflowStepDraft,
} from '@/lib/tasks/workflow-template-draft.shared';
import { useFieldProblemText } from './use-field-problem-text';
import { WorkflowStepCard } from './WorkflowStepCard';

const LABEL_SEPARATOR = ', ';

const sectionCard =
    'rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-4 space-y-4';

const NEW_TEXTS = { title: 'newTitle', save: 'create', done: 'created' } as const;
const EDIT_TEXTS = { title: 'editTitle', save: 'save', done: 'saved' } as const;

function textsFor(template: TaskTemplateRow | undefined) {
    if (template) return EDIT_TEXTS;
    return NEW_TEXTS;
}

interface RefusedStep {
    key: string;
    reason: TaskTemplateStepRefusal;
}

function stepsAtStart(template: TaskTemplateRow | undefined): WorkflowStepDraft[] {
    if (!template) return firstWorkflowSteps();
    return workflowStepsOf(template.steps);
}

function withPatch(
    steps: WorkflowStepDraft[],
    key: string,
    patch: Partial<WorkflowStepDraft>,
): WorkflowStepDraft[] {
    return steps.map((step) => {
        if (step.key !== key) return step;
        return { ...step, ...patch };
    });
}

function hasStepProblem(step: WorkflowStepDraft): boolean {
    return stepTitleProblem(step) !== null || stepPromptProblem(step) !== null;
}

/**
 * Writes a workflow template: a new one, or with `template` an existing one. The fields of a step
 * that have no control here (its own Work, more repositories, the suggested Agent template) go
 * back to the API as they came, because saving replaces every step.
 */
export function WorkflowTemplateForm({
    template,
    agents,
    agentsFailed = false,
}: {
    template?: TaskTemplateRow;
    agents: AgentPickerOption[];
    /** The Agents could not be read: the pickers stay empty and the page says so. */
    agentsFailed?: boolean;
}) {
    const t = useTranslations('dashboard.workflowEditor');
    const tTasks = useTranslations('dashboard.tasksPage');
    const router = useRouter();
    const problemText = useFieldProblemText();
    const [pending, startSave] = useTransition();
    const formRef = useRef<HTMLDivElement>(null);
    const texts = textsFor(template);

    const labelsAtStart = (template?.labels ?? []).join(LABEL_SEPARATOR);
    const [name, setName] = useState(template?.name ?? '');
    const [description, setDescription] = useState(template?.description ?? '');
    const [labelsText, setLabelsText] = useState(labelsAtStart);
    const [steps, setSteps] = useState<WorkflowStepDraft[]>(() => stepsAtStart(template));
    const [refusedStep, setRefusedStep] = useState<RefusedStep | null>(null);
    const [addedKey, setAddedKey] = useState<string | null>(null);
    const [failedTries, setFailedTries] = useState(0);

    const showsProblems = failedTries > 0;
    const nameProblem = workflowNameProblem(name);
    const descriptionProblem = workflowDescriptionProblem(description);
    const labelTooLong = hasTooLongLabel(labelsText);
    const isFull = steps.length >= TASK_TEMPLATE_MAX_STEPS;
    const hasProblem =
        nameProblem !== null ||
        descriptionProblem !== null ||
        labelTooLong ||
        steps.some(hasStepProblem);
    const shownNameProblem = problemAfterTry(showsProblems, nameProblem);

    useEffect(() => {
        if (failedTries === 0) return;
        const firstWrongField =
            formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
        firstWrongField?.focus();
    }, [failedTries]);

    const changeStep = (key: string, patch: Partial<WorkflowStepDraft>) => {
        setSteps((current) => withPatch(current, key, patch));
        if (refusedStep?.key === key) setRefusedStep(null);
    };

    const refusalOf = (key: string): TaskTemplateStepRefusal | null => {
        if (refusedStep?.key !== key) return null;
        return refusedStep.reason;
    };

    const labelsProblem = (): string | undefined => {
        if (!labelTooLong) return undefined;
        return t('errors.labelTooLong', { max: TASK_TEMPLATE_LABEL_MAX_LENGTH });
    };

    const addOneStep = () => {
        const next = addStep(steps);
        setSteps(next);
        setAddedKey(next[next.length - 1].key);
    };

    const valuesToSave = (): SaveTaskTemplateInput => {
        const values: SaveTaskTemplateInput = {
            name: name.trim(),
            description: workflowDescription(description),
            steps: workflowStepInputs(steps),
        };
        if (labelsText !== labelsAtStart) values.labels = workflowLabels(labelsText);
        return values;
    };

    const save = (values: SaveTaskTemplateInput): Promise<SaveTaskTemplateResult> => {
        if (template) return updateTaskTemplateAction(template.id, values);
        return createTaskTemplateAction(values);
    };

    const finish = (savedName: string) => {
        toast.success(t(texts.done, { name: savedName }));
        router.push(ROUTES.DASHBOARD_TASK_TEMPLATES);
        router.refresh();
    };

    const submit = () => {
        if (hasProblem) {
            setFailedTries((tries) => tries + 1);
            return;
        }
        setRefusedStep(null);
        startSave(async () => {
            try {
                const result = await save(valuesToSave());
                if (result.success) {
                    finish(result.template.name);
                    return;
                }
                const refused = steps[result.step];
                if (refused) setRefusedStep({ key: refused.key, reason: result.reason });
                toast.error(t('stepRefused', { number: result.step + 1 }));
            } catch {
                toast.error(t('saveError'));
            }
        });
    };

    return (
        <div ref={formRef} className="mx-auto w-full max-w-3xl space-y-5">
            <div>
                <Link
                    href={ROUTES.DASHBOARD_TASK_TEMPLATES}
                    className="text-xs text-text-muted hover:text-text"
                >
                    <span aria-hidden>
                        <TextArrow to="back" />
                    </span>{' '}
                    {tTasks('templatesPage.title')}
                </Link>
                <div className="mt-3 flex items-start gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-warning/20 bg-warning/10">
                        <Workflow className="size-4 text-warning" aria-hidden />
                    </div>
                    <div className="min-w-0">
                        <h1 className="text-2xl font-semibold text-text dark:text-text-dark">
                            {t(texts.title)}
                        </h1>
                        <p className="mt-1 text-sm text-text-secondary dark:text-text-secondary-dark">
                            {t('subtitle')}
                        </p>
                    </div>
                </div>
            </div>

            <section className={sectionCard}>
                <Input
                    label={t('name')}
                    dir="auto"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder={t('namePlaceholder')}
                    disabled={pending}
                    error={problemText(shownNameProblem, t('errors.nameMissing'))}
                    aria-invalid={shownNameProblem !== null}
                    data-testid="workflow-name"
                />
                <Textarea
                    label={t('description')}
                    dir="auto"
                    rows={2}
                    className="resize-y"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder={t('descriptionPlaceholder')}
                    disabled={pending}
                    error={problemText(descriptionProblem, '')}
                    aria-invalid={descriptionProblem !== null}
                    data-testid="workflow-description"
                />
                <div>
                    <Input
                        label={t('labels')}
                        dir="auto"
                        value={labelsText}
                        onChange={(event) => setLabelsText(event.target.value)}
                        disabled={pending}
                        error={labelsProblem()}
                        aria-invalid={labelTooLong}
                        data-testid="workflow-labels"
                    />
                    <p className="mt-1.5 text-xs text-text-muted dark:text-text-muted-dark">
                        {t('labelsHint')}
                    </p>
                </div>
            </section>

            <section className="space-y-3">
                <h2 className="text-sm font-semibold text-text dark:text-text-dark">
                    {t('steps')}
                </h2>
                {agentsFailed && (
                    <p role="alert" className="text-xs text-danger">
                        {t('agentsLoadError')}
                    </p>
                )}
                <ol className="space-y-3">
                    {steps.map((step, index) => (
                        <WorkflowStepCard
                            key={step.key}
                            step={step}
                            number={index + 1}
                            total={steps.length}
                            startsAfterChoices={stepsToStartAfter(steps, step.key)}
                            agents={agents}
                            disabled={pending}
                            canDuplicate={!isFull}
                            showsProblems={showsProblems}
                            refusal={refusalOf(step.key)}
                            focusTitle={step.key === addedKey}
                            onChange={(patch) => changeStep(step.key, patch)}
                            onMove={(move) => setSteps(moveStep(steps, step.key, move))}
                            onDuplicate={() => setSteps(duplicateStep(steps, step.key))}
                            onRemove={() => setSteps(removeStep(steps, step.key))}
                        />
                    ))}
                </ol>
                <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending || isFull}
                    onClick={addOneStep}
                    data-testid="workflow-add-step"
                >
                    <Plus className="size-4" aria-hidden />
                    {t('addStep')}
                </Button>
                {isFull && (
                    <p className="text-xs text-text-muted dark:text-text-muted-dark">
                        {t('stepsFull', { max: TASK_TEMPLATE_MAX_STEPS })}
                    </p>
                )}
            </section>

            {showsProblems && hasProblem && (
                <p role="alert" className="text-sm text-danger">
                    {t('errors.checkFields')}
                </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
                <Button variant="ghost" href={ROUTES.DASHBOARD_TASK_TEMPLATES} disabled={pending}>
                    {t('cancel')}
                </Button>
                <Button loading={pending} onClick={submit} data-testid="workflow-save">
                    {t(texts.save)}
                </Button>
            </div>
        </div>
    );
}
