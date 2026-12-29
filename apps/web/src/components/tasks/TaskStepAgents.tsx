'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { readStepAgentsAction } from '@/app/actions/task-templates';
import { useCreateReadyMadeAgent } from '@/components/agents/use-create-ready-made-agent';
import { AGENT_READ_LIMIT, AgentSelect } from '@/components/tasks/AgentSelect';
import {
    withChoice,
    withStepAgents,
    type StepAgentChoices,
} from '@/components/tasks/task-step-agents';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import type { AgentPickerOption } from '@/lib/api/agents.shared';
import type {
    ReadStepAgentsResult,
    TaskTemplateRow,
    TaskTemplateStepAgent,
    TaskTemplateStepRow,
} from '@/lib/api/task-templates.shared';

const NO_STEPS: TaskTemplateStepAgent[] = [];

interface TaskStepAgentsProps {
    template: TaskTemplateRow;
    /** Where the workflow starts: an Agent of that place goes before one for everything. */
    workId: string | null;
    missionId: string | null;
    ideaId: string | null;
    choices: StepAgentChoices;
    onChoicesChange: (choices: StepAgentChoices) => void;
    disabled: boolean;
}

/** The steps of a workflow before it starts: who does which, and how to change it. */
export function TaskStepAgents({
    template,
    workId,
    missionId,
    ideaId,
    choices,
    onChoicesChange,
    disabled,
}: TaskStepAgentsProps) {
    const t = useTranslations('dashboard.tasksPage.stepAgents');
    const tReadyMade = useTranslations('dashboard.agentsPage.readyMade');
    const [read, setRead] = useState<ReadStepAgentsResult | null>(null);
    const [readCount, setReadCount] = useState(0);
    const { create, isCreating, creatingSlug, refusal } = useCreateReadyMadeAgent(() =>
        setReadCount((count) => count + 1),
    );

    useEffect(() => {
        let isCurrent = true;
        void (async () => {
            const place = { workId, missionId, ideaId };
            const answer = await readStepAgentsAction(place, AGENT_READ_LIMIT).catch(
                (): ReadStepAgentsResult => ({ success: false }),
            );
            if (isCurrent) setRead(answer);
        })();
        return () => {
            isCurrent = false;
        };
    }, [workId, missionId, ideaId, readCount]);

    const shownSteps = useMemo(() => {
        if (!read?.success) return NO_STEPS;
        return read.templates.find((row) => row.templateId === template.id)?.steps ?? NO_STEPS;
    }, [read, template.id]);
    const agents = useMemo(
        () => withStepAgents(read?.success ? read.agents : [], shownSteps),
        [read, shownSteps],
    );

    return (
        <div data-testid="task-step-agents">
            <p className="text-xs font-medium text-text dark:text-text-dark mb-1">{t('title')}</p>
            {read?.success === false && (
                <p className="mb-1 text-[11px] text-danger" role="alert">
                    {t('loadFailed')}
                </p>
            )}
            {refusal && (
                <p className="mb-1 text-[11px] text-danger" role="alert">
                    {refusal.text}{' '}
                    {refusal.wayOut && (
                        <Link
                            href={refusal.wayOut.href}
                            target="_blank"
                            className="font-medium underline"
                        >
                            {tReadyMade(refusal.wayOut.label, { name: refusal.name })}
                        </Link>
                    )}
                </p>
            )}
            <ol className="list-decimal ps-4 space-y-2" aria-busy={read === null}>
                {template.steps.map((step) => {
                    const shown = shownSteps.find((row) => row.position === step.position);
                    return (
                        <StepRow
                            key={step.id}
                            step={step}
                            shown={shown ?? null}
                            isLoading={read === null}
                            agents={agents}
                            choice={choices[step.position]}
                            onChoose={(agentId) => {
                                if (shown) onChoicesChange(withChoice(choices, shown, agentId));
                            }}
                            onAdd={create}
                            isAdding={shown?.readyMade?.slug === creatingSlug}
                            disabled={disabled || isCreating}
                        />
                    );
                })}
            </ol>
        </div>
    );
}

interface StepRowProps {
    step: TaskTemplateStepRow;
    /** `null` while it is read, and when it could not be. */
    shown: TaskTemplateStepAgent | null;
    isLoading: boolean;
    agents: AgentPickerOption[];
    choice: string | undefined;
    onChoose: (agentId: string) => void;
    onAdd: (readyMade: { slug: string; name: string }) => void;
    isAdding: boolean;
    disabled: boolean;
}

function StepRow({
    step,
    shown,
    isLoading,
    agents,
    choice,
    onChoose,
    onAdd,
    isAdding,
    disabled,
}: StepRowProps) {
    const t = useTranslations('dashboard.tasksPage.stepAgents');
    const tForm = useTranslations('dashboard.tasksPage.newDialog');
    const tStatus = useTranslations('dashboard.agentsPage.status');
    const fieldId = `task-step-agent-${step.id}`;
    const agentId = choice ?? shown?.agent?.id ?? '';
    const isPaused = agents.find((agent) => agent.id === agentId)?.status === 'paused';
    const missing = agentId === '' && shown?.agent === null ? shown.readyMade : null;

    return (
        <li className="text-[11px] text-text-muted dark:text-text-muted-dark">
            <div className="grid grid-cols-1 gap-1 @lg/main:grid-cols-2 @lg/main:gap-3">
                <label htmlFor={fieldId} className="min-w-0 break-words @lg/main:pt-1.5">
                    <span dir="auto">{step.title}</span>
                    {step.requiresApproval && (
                        <span className="ms-1.5 text-[10px] uppercase tracking-wide text-warning">
                            {tForm('stepApproval')}
                        </span>
                    )}
                </label>
                {isLoading && (
                    <div
                        className="h-8 animate-pulse rounded-md border border-border/60 bg-card motion-reduce:animate-none dark:border-border-dark/60 dark:bg-card-primary-dark"
                        aria-hidden
                    />
                )}
                {shown && (
                    <div className="min-w-0 space-y-1">
                        <AgentSelect
                            id={fieldId}
                            value={agentId}
                            onValueChange={onChoose}
                            disabled={disabled}
                            size="xs"
                            noneLabel={t('nobody')}
                            preloadedAgents={agents}
                            testId={`task-step-agent-${step.position}`}
                        />
                        {isPaused && (
                            <p className="text-warning">
                                <span className="font-medium">{tStatus('paused')}</span>{' '}
                                <span>{tStatus('pausedHint')}</span>
                            </p>
                        )}
                        {missing && (
                            <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                loading={isAdding}
                                disabled={disabled}
                                onClick={() => onAdd(missing)}
                                data-testid={`task-step-add-${step.position}`}
                            >
                                <Plus className="h-3 w-3" aria-hidden />
                                {t('add', { name: missing.name })}
                            </Button>
                        )}
                    </div>
                )}
            </div>
        </li>
    );
}
