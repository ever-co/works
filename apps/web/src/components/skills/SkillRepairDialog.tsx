'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type {
    SkillCardState,
    SkillOpenRepair,
    SkillReadinessDetail,
    SkillRequirement,
} from '@ever-works/contracts';
import { listSkillBindingsAction } from '@/app/actions/skills';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { useOpenRepairText } from '@/components/skills/SkillOpenRepairNote';
import { useBindingTargetNames } from '@/components/skills/use-binding-target-names';
import { useSkillRepair } from '@/components/skills/use-skill-repair';
import { AgentSelect } from '@/components/tasks/AgentSelect';
import type { AgentPickerOption } from '@/lib/api/agents.shared';
import type { SkillBinding, SkillReadiness, SkillRepairAnswer } from '@/lib/api/skills';
import { ROUTES } from '@/lib/constants';
import {
    SKILL_CARD_STATE_BODY_KEYS,
    SKILL_REQUIREMENT_KIND_KEYS,
    hiddenUnmetRequirementCount,
    isSkillMuted,
    isSkillUnattached,
    missingRequirementCount,
    skillRequirementFixLabelKey,
    skillRequirementRowHref,
    skillRequirementStatusKey,
    unmetSkillRequirements,
} from '@/lib/skill-readiness';

const NOTE_CLASS = 'text-xs text-text-secondary dark:text-text-secondary-dark';

interface RepairDialogProps {
    skill: { id: string; title: string };
    state: SkillCardState;
    detail: SkillReadinessDetail | null;
    /** The Skill is attached nowhere, and the person wants to choose where. */
    onAttach: () => void;
    onRepaired: (readiness: SkillReadiness) => void;
    onAlreadyOpen: (openRepair: SkillOpenRepair) => void;
}

/** What is wrong with a Skill, where each part of it is fixed, and the way to ask an Agent. */
export function SkillRepairDialog({
    open,
    onOpenChange,
    ...props
}: RepairDialogProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg">
                <RepairDialogBody {...props} onClose={() => onOpenChange(false)} />
                <DialogClose onClose={() => onOpenChange(false)} />
            </DialogContent>
        </Dialog>
    );
}

function RepairDialogBody({
    skill,
    onAttach,
    onRepaired,
    onAlreadyOpen,
    onClose,
    ...found
}: RepairDialogProps & { onClose: () => void }) {
    const t = useTranslations('dashboard.skillsPage.repair');
    // As it was when the dialog opened: the page behind it moves on first, while it still closes.
    const [{ state, detail }] = useState(found);
    const { isBusy, error, openRepair, repair } = useSkillRepair(skill.id, {
        onRepaired,
        onAlreadyOpen,
    });
    const [agent, setAgent] = useState<AgentPickerOption | null>(null);
    const announce = useHandOverToast();

    const ask = async (chosen: AgentPickerOption, restart: boolean) => {
        const answer = await repair({ action: 'delegate', agentId: chosen.id, restart });
        if (!answer) return;
        announce(answer, chosen.name);
        onClose();
    };

    const unmute = async () => {
        const answer = await repair({ action: 'unmute' });
        if (answer) onClose();
    };

    return (
        <div className="space-y-4" data-testid="skill-repair-dialog">
            <DialogHeader className="mb-0">
                <div className="pe-8">
                    <DialogTitle
                        dir="auto"
                        className="break-words text-sm font-medium text-text dark:text-text-dark"
                    >
                        {t('dialogTitle', { title: skill.title })}
                    </DialogTitle>
                </div>
                <DialogDescription>
                    <ProblemText state={state} detail={detail} />
                </DialogDescription>
            </DialogHeader>
            {openRepair ? (
                <AlreadyOpen
                    openRepair={openRepair}
                    isBusy={isBusy}
                    nextAgent={agent}
                    onStartOver={(chosen) => void ask(chosen, true)}
                />
            ) : (
                <>
                    {isSkillUnattached(state, detail) ? (
                        <Button size="sm" variant="secondary" onClick={onAttach}>
                            {t('attachOpen')}
                        </Button>
                    ) : null}
                    {isSkillMuted(state, detail) ? (
                        <MutedBindings
                            skillId={skill.id}
                            isBusy={isBusy}
                            onUnmute={() => void unmute()}
                        />
                    ) : null}
                    <MissingItems detail={detail} />
                    <AskAgent
                        agent={agent}
                        preferredAgentIds={detail?.evaluatedForAgentIds}
                        isBusy={isBusy}
                        onChoose={setAgent}
                        onAsk={(chosen) => void ask(chosen, false)}
                    />
                </>
            )}
            {error ? (
                <p className="text-xs text-danger" role="alert">
                    {error}
                </p>
            ) : null}
        </div>
    );
}

function useHandOverToast() {
    const t = useTranslations('dashboard.skillsPage.repair');
    return ({ runState }: SkillRepairAnswer, agentName: string) => {
        if (runState === 'failed') {
            toast.warning(t('notStarted', { agentName }));
            return;
        }
        if (runState === 'queued') {
            toast.success(t('queued', { agentName }));
            return;
        }
        toast.success(t('handedOver', { agentName }));
    };
}

function ProblemText({
    state,
    detail,
}: {
    state: SkillCardState;
    detail: SkillReadinessDetail | null;
}) {
    const t = useTranslations('dashboard.skillsPage.repair');
    const tReadiness = useTranslations('dashboard.skillsPage.readiness');
    if (isSkillMuted(state, detail)) return tReadiness('needsSetupMuted');
    const missingCount = missingRequirementCount(detail);
    if (state === 'missing_requirements' && missingCount > 0) {
        return t('missingCount', { count: missingCount });
    }
    return tReadiness(SKILL_CARD_STATE_BODY_KEYS[state]);
}

function MissingItems({ detail }: { detail: SkillReadinessDetail | null }) {
    const tReadiness = useTranslations('dashboard.skillsPage.readiness');
    const unmet = unmetSkillRequirements(detail);
    const hiddenCount = hiddenUnmetRequirementCount(detail);
    if (unmet.length === 0) return null;
    return (
        <ul
            className="divide-y divide-border/40 dark:divide-border-dark/40"
            data-testid="skill-repair-items"
        >
            {unmet.map((requirement) => (
                <MissingItem key={`${requirement.kind}:${requirement.id}`} item={requirement} />
            ))}
            {hiddenCount > 0 ? (
                <li className={`py-2 ${NOTE_CLASS}`}>
                    {tReadiness('truncated', { count: hiddenCount })}
                </li>
            ) : null}
        </ul>
    );
}

/** An item without a page of its own keeps its button, switched off, beside the reason. */
function MissingItem({ item }: { item: SkillRequirement }) {
    const t = useTranslations('dashboard.skillsPage.repair');
    const tReadiness = useTranslations('dashboard.skillsPage.readiness');
    const reasonId = useId();
    const href = skillRequirementRowHref(item);
    const isCredential = item.kind === 'credential';
    const reason = isCredential ? tReadiness('fixCredentialHint') : t('noPage');
    const isOutOfReach = !href && item.status !== 'unknown';

    return (
        <li className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0 flex-1 basis-48">
                <p className="text-xs text-text dark:text-text-dark">
                    {tReadiness(SKILL_REQUIREMENT_KIND_KEYS[item.kind])}:{' '}
                    <code dir="ltr" className="break-all font-mono">
                        {item.id}
                    </code>
                </p>
                <p className={NOTE_CLASS}>{tReadiness(skillRequirementStatusKey(item))}</p>
                {isOutOfReach ? (
                    <p id={reasonId} className={NOTE_CLASS}>
                        {reason}
                    </p>
                ) : null}
            </div>
            {href ? (
                <Button size="sm" variant="secondary" href={href}>
                    {tReadiness(skillRequirementFixLabelKey(item))}
                </Button>
            ) : null}
            {isOutOfReach ? (
                <Button size="sm" variant="secondary" disabled aria-describedby={reasonId}>
                    {t('setIt')}
                </Button>
            ) : null}
        </li>
    );
}

function MutedBindings({
    skillId,
    isBusy,
    onUnmute,
}: {
    skillId: string;
    isBusy: boolean;
    onUnmute: () => void;
}) {
    const t = useTranslations('dashboard.skillsPage.repair');
    const tDetail = useTranslations('dashboard.skillsPage.detail');
    const tUi = useTranslations('common.ui');
    const [bindings, setBindings] = useState<SkillBinding[] | null>(null);
    const [hasFailed, setHasFailed] = useState(false);
    const muted = (bindings ?? []).filter((binding) => !binding.injectIntoAgent);
    const names = useBindingTargetNames(muted);
    const isLoading = bindings === null && !hasFailed;

    useEffect(() => {
        let isCancelled = false;
        listSkillBindingsAction(skillId).then(
            (rows) => {
                if (!isCancelled) setBindings(rows);
            },
            () => {
                if (!isCancelled) setHasFailed(true);
            },
        );
        return () => {
            isCancelled = true;
        };
    }, [skillId]);

    return (
        <div className="space-y-2">
            {isLoading ? <p className={NOTE_CLASS}>{tDetail('picker.loading')}</p> : null}
            {hasFailed ? <p className={NOTE_CLASS}>{tUi('listLoadFailed')}</p> : null}
            {muted.length > 0 ? (
                <ul className="space-y-1" data-testid="skill-repair-muted">
                    {muted.map((binding) => (
                        <li key={binding.id} className="text-xs text-text dark:text-text-dark">
                            {tDetail(binding.targetType)}
                            {binding.targetId ? (
                                <span className="ms-1.5 break-words text-text-secondary dark:text-text-secondary-dark">
                                    <span dir="auto">
                                        {names.get(binding.targetId) ??
                                            binding.targetId.slice(0, 8)}
                                    </span>
                                </span>
                            ) : null}
                        </li>
                    ))}
                </ul>
            ) : null}
            <Button
                size="sm"
                variant="secondary"
                onClick={onUnmute}
                disabled={isBusy || isLoading}
                data-testid="skill-repair-unmute"
            >
                {t('unmute')}
            </Button>
        </div>
    );
}

/** A paused Agent is only the first choice when every other one is paused too. */
function agentToBeginWith(
    options: AgentPickerOption[],
    preferredAgentIds: string[],
): AgentPickerOption | null {
    const awake = options.filter((option) => option.status !== 'paused');
    const candidates = awake.length > 0 ? awake : options;
    const preferred = candidates.find((option) => preferredAgentIds.includes(option.id));
    return preferred ?? candidates[0] ?? null;
}

function AskAgent({
    agent,
    preferredAgentIds = [],
    isBusy,
    onChoose,
    onAsk,
}: {
    agent: AgentPickerOption | null;
    /** The Agents the Skill reaches: one of them is chosen to begin with. */
    preferredAgentIds?: string[];
    isBusy: boolean;
    onChoose: (agent: AgentPickerOption | null) => void;
    onAsk: (agent: AgentPickerOption) => void;
}) {
    const t = useTranslations('dashboard.skillsPage.repair');
    const tDetail = useTranslations('dashboard.skillsPage.detail');
    const selectId = useId();
    const [agents, setAgents] = useState<AgentPickerOption[] | null>(null);

    const onAgentsLoaded = (options: AgentPickerOption[]) => {
        setAgents(options);
        onChoose(agentToBeginWith(options, preferredAgentIds));
    };

    const submit = (event: React.FormEvent) => {
        event.preventDefault();
        if (agent && !isBusy) onAsk(agent);
    };

    const hasNoAgents = agents?.length === 0;

    return (
        <form
            onSubmit={submit}
            className="space-y-2 border-t border-border/60 pt-4 dark:border-border-dark/60"
        >
            <h3 className="text-xs font-medium text-text dark:text-text-dark">{t('orHand')}</h3>
            {hasNoAgents ? (
                <div className="flex flex-wrap items-center gap-2">
                    <p className={NOTE_CLASS}>{t('noAgents')}</p>
                    <Button size="sm" variant="secondary" href={ROUTES.DASHBOARD_AGENT_NEW}>
                        {t('createAgent')}
                    </Button>
                </div>
            ) : (
                <>
                    <label htmlFor={selectId} className={`block ${NOTE_CLASS}`}>
                        {tDetail('agent')}
                    </label>
                    <div className="flex flex-wrap items-start gap-2">
                        <div className="min-w-0 flex-1 basis-40">
                            <AgentSelect
                                id={selectId}
                                size="sm"
                                value={agent?.id ?? ''}
                                onValueChange={(id) =>
                                    onChoose(agents?.find((option) => option.id === id) ?? null)
                                }
                                noneLabel={t('chooseAgent')}
                                testId="skill-repair-agent"
                                onAgentsLoaded={onAgentsLoaded}
                            />
                        </div>
                        <Button
                            type="submit"
                            size="sm"
                            disabled={!agent}
                            loading={isBusy}
                            className="h-auto min-h-8 max-w-full whitespace-normal break-words"
                            data-testid="skill-repair-submit"
                        >
                            {agent ? t('askNamed', { agentName: agent.name }) : t('ask')}
                        </Button>
                    </div>
                    <p className={NOTE_CLASS}>{t('handBody')}</p>
                </>
            )}
        </form>
    );
}

/** An Agent is on it already: its Task is shown, and it can make room for a new one. */
function AlreadyOpen({
    openRepair,
    isBusy,
    nextAgent,
    onStartOver,
}: {
    openRepair: SkillOpenRepair;
    isBusy: boolean;
    nextAgent: AgentPickerOption | null;
    onStartOver: (agent: AgentPickerOption) => void;
}) {
    const t = useTranslations('dashboard.skillsPage.repair');
    const openRepairText = useOpenRepairText();
    return (
        <div className="space-y-3" data-testid="skill-repair-already-open">
            <p dir="auto" className="break-words text-xs text-text dark:text-text-dark">
                {openRepairText(openRepair)}
            </p>
            <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" href={ROUTES.DASHBOARD_TASK(openRepair.taskId)}>
                    {t('openTask')}
                </Button>
                {nextAgent ? (
                    <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onStartOver(nextAgent)}
                        loading={isBusy}
                        data-testid="skill-repair-start-over"
                    >
                        {t('startOver')}
                    </Button>
                ) : null}
            </div>
            {nextAgent ? (
                <p className={NOTE_CLASS}>{t('startOverNote', { agentName: nextAgent.name })}</p>
            ) : null}
        </div>
    );
}
