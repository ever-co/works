'use client';

import { useId, useState, useTransition } from 'react';
import { Shield } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { updateMissionAction } from '@/app/actions/dashboard/missions';
import { capInputToCents } from '@/components/agents/agent-budget-cap';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { MoneyField } from '@/components/work-agent/money-field';
import type { Mission } from '@/lib/api/missions';
import { useMoneyDraft } from '@/lib/hooks/use-money-draft';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { formatMoneyCents, WITHOUT_EMPTY_CENTS } from '@/lib/utils/money';
import { shortMoneyText } from '@/lib/utils/typed-money';
import {
    guardrailsToStore,
    MAX_RUN_BUDGET_CENTS,
    otherGuardrails,
    readMissionGuardrails,
    type MissionGuardrails,
} from './mission-guardrails';

const sectionCard =
    'rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5';

const mutedText = 'text-xs text-text-muted dark:text-text-muted-dark';

const MIN_RUN_BUDGET_CENTS = 1;

/** Zero would store "no limit", which is what an empty field says. */
function runBudgetToCents(value: string): number | null {
    const cents = capInputToCents(value);
    const isLimit = cents !== null && cents >= MIN_RUN_BUDGET_CENTS;
    if (!isLimit) return null;
    return cents;
}

/**
 * **Guardrails**: the two a Mission's runs follow, in words, with a small form to change them.
 * Everything else that is stored under `guardrailsOverride` stays as it is.
 */
export function MissionGuardrailsCard({
    mission,
    canEdit,
    onMissionChange,
}: {
    mission: Mission;
    canEdit: boolean;
    onMissionChange: (mission: Mission) => void;
}) {
    const t = useTranslations('dashboard.missionDetail.guardrails');
    const [isEditing, setIsEditing] = useState(false);
    const [isSaving, startSaving] = useTransition();
    const guardrails = readMissionGuardrails(mission.guardrailsOverride);

    const save = (wanted: MissionGuardrails) => {
        startSaving(async () => {
            try {
                const updated = await updateMissionAction(mission.id, {
                    guardrailsOverride: guardrailsToStore(mission.guardrailsOverride, wanted),
                });
                onMissionChange(updated);
                setIsEditing(false);
                toast.success(t('saved'));
            } catch (error) {
                toast.error(readableErrorMessage(error, t('saveError')));
            }
        });
    };

    return (
        <section className={sectionCard} data-testid="mission-guardrails">
            <div className="flex items-center gap-2.5 mb-4">
                <div className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 border bg-surface-secondary dark:bg-surface-secondary-dark border-border/60 dark:border-border-dark/60">
                    <Shield className="w-3.5 h-3.5 text-text-secondary dark:text-text-secondary-dark" />
                </div>
                <h2 className="text-sm font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h2>
            </div>
            {isEditing ? (
                <GuardrailsForm
                    guardrails={guardrails}
                    filesTasks={mission.outputMode === 'tasks' || mission.outputMode === 'both'}
                    isSaving={isSaving}
                    onSave={save}
                    onCancel={() => setIsEditing(false)}
                />
            ) : (
                <>
                    <GuardrailsInWords
                        guardrails={guardrails}
                        canEdit={canEdit}
                        isSaving={isSaving}
                        onSave={save}
                    />
                    <OtherGuardrailsNote mission={mission} />
                    {canEdit && (
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="mt-3 border border-border dark:border-border-dark"
                            disabled={isSaving}
                            onClick={() => setIsEditing(true)}
                            data-testid="mission-guardrails-edit"
                        >
                            {t('edit')}
                        </Button>
                    )}
                </>
            )}
        </section>
    );
}

function OtherGuardrailsNote({ mission }: { mission: Mission }) {
    const t = useTranslations('dashboard.missionDetail.guardrails');
    const hasOthers = Object.keys(otherGuardrails(mission.guardrailsOverride)).length > 0;
    if (!hasOthers) return null;
    return <p className={`${mutedText} mt-3`}>{t('othersKept')}</p>;
}

function GuardrailsInWords({
    guardrails,
    canEdit,
    isSaving,
    onSave,
}: {
    guardrails: MissionGuardrails;
    canEdit: boolean;
    isSaving: boolean;
    onSave: (wanted: MissionGuardrails) => void;
}) {
    const t = useTranslations('dashboard.missionDetail.guardrails');
    const locale = useLocale();
    const { needsApproval, runBudgetCents } = guardrails;
    const hasNone = !needsApproval && runBudgetCents === null;
    if (hasNone) return <p className={mutedText}>{t('none')}</p>;

    return (
        <ul className="space-y-2">
            {needsApproval && (
                <GuardrailInWords
                    text={t('approvalOn')}
                    canEdit={canEdit}
                    isSaving={isSaving}
                    onRemove={() => onSave({ ...guardrails, needsApproval: false })}
                />
            )}
            {runBudgetCents !== null && (
                <GuardrailInWords
                    text={t('budgetOn', {
                        amount: formatMoneyCents(
                            runBudgetCents,
                            'usd',
                            locale,
                            WITHOUT_EMPTY_CENTS,
                        ),
                    })}
                    canEdit={canEdit}
                    isSaving={isSaving}
                    onRemove={() => onSave({ ...guardrails, runBudgetCents: null })}
                />
            )}
        </ul>
    );
}

function GuardrailInWords({
    text,
    canEdit,
    isSaving,
    onRemove,
}: {
    text: string;
    canEdit: boolean;
    isSaving: boolean;
    onRemove: () => void;
}) {
    const t = useTranslations('dashboard.missionDetail.guardrails');
    const textId = useId();
    return (
        <li className="flex items-start justify-between gap-3 text-xs text-text dark:text-text-dark">
            <span id={textId} className="min-w-0 wrap-break-word">
                {text}
            </span>
            {canEdit && (
                <button
                    type="button"
                    aria-describedby={textId}
                    disabled={isSaving}
                    onClick={onRemove}
                    className="shrink-0 text-text-muted underline-offset-2 hover:text-danger hover:underline disabled:opacity-50 dark:text-text-muted-dark"
                >
                    {t('remove')}
                </button>
            )}
        </li>
    );
}

function GuardrailsForm({
    guardrails,
    filesTasks,
    isSaving,
    onSave,
    onCancel,
}: {
    guardrails: MissionGuardrails;
    filesTasks: boolean;
    isSaving: boolean;
    onSave: (wanted: MissionGuardrails) => void;
    onCancel: () => void;
}) {
    const t = useTranslations('dashboard.missionDetail.guardrails');
    const tOutput = useTranslations('dashboard.missionDetail.output');
    const locale = useLocale();
    const [needsApproval, setNeedsApproval] = useState(guardrails.needsApproval);
    const runBudget = useMoneyDraft(runBudgetToCents, {
        initialCents: guardrails.runBudgetCents,
        minCents: MIN_RUN_BUDGET_CENTS,
        maxCents: MAX_RUN_BUDGET_CENTS,
        stepCents: 100,
        textOf: shortMoneyText,
    });

    const askForAmount = () => {
        const [min, max] = [MIN_RUN_BUDGET_CENTS, MAX_RUN_BUDGET_CENTS].map((cents) =>
            formatMoneyCents(cents, 'usd', locale, WITHOUT_EMPTY_CENTS),
        );
        toast.error(t('amountNeeded', { field: t('budgetLabel'), min, max }));
    };

    // An unclear amount is asked about under the field, so nothing is saved for it here.
    const submit = () => {
        const typed = runBudget.readDraft();
        if (typed.kind === 'invalid') askForAmount();
        if (typed.kind === 'empty') onSave({ needsApproval, runBudgetCents: null });
        if (typed.kind === 'amount') onSave({ needsApproval, runBudgetCents: typed.cents });
    };

    return (
        <div className="space-y-4" data-testid="mission-guardrails-form">
            <div className="space-y-1.5">
                <Checkbox
                    label={t('approvalLabel')}
                    checked={needsApproval}
                    disabled={isSaving}
                    onChange={(event) => setNeedsApproval(event.target.checked)}
                />
                <p className={mutedText}>{t('approvalOn')}</p>
                {!filesTasks && (
                    <p className={mutedText}>
                        {t('approvalNeedsTasks', { section: tOutput('title') })}
                    </p>
                )}
            </div>
            <div className="space-y-1.5">
                <MoneyField label={t('budgetLabel')} draft={runBudget} />
                <p className={mutedText}>{t('budgetHint')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" onClick={submit} loading={isSaving}>
                    {t('save')}
                </Button>
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={onCancel}
                    disabled={isSaving}
                >
                    {t('cancel')}
                </Button>
            </div>
        </div>
    );
}
