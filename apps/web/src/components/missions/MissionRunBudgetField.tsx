'use client';

import { useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { capInputToCents } from '@/components/agents/agent-budget-cap';
import { Button } from '@/components/ui/button';
import { MoneyField } from '@/components/work-agent/money-field';
import { updateMissionAction } from '@/app/actions/dashboard/missions';
import type { Mission } from '@/lib/api/missions';
import { useMoneyDraft } from '@/lib/hooks/use-money-draft';
import { useOutsideValue } from '@/lib/hooks/use-outside-value';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { formatMoneyCents, WITHOUT_EMPTY_CENTS } from '@/lib/utils/money';
import { shortMoneyText } from '@/lib/utils/typed-money';

/** The bounds the API enforces. */
const RUN_BUDGET = { minCents: 0, maxCents: 1_000_000, stepCents: 100, textOf: shortMoneyText };

function storedCapCents(mission: Mission): number | null {
    const stored = mission.guardrailsOverride?.maxBudgetCentsPerRun;
    if (typeof stored !== 'number') return null;
    return stored;
}

/** The API replaces the guardrails as a whole, so the others go along unchanged. */
function guardrailsWithCap(mission: Mission, capCents: number | null) {
    const guardrails = { ...mission.guardrailsOverride };
    delete guardrails.maxBudgetCentsPerRun;
    if (capCents !== null) guardrails.maxBudgetCentsPerRun = capCents;
    const isEmpty = Object.keys(guardrails).length === 0;
    if (isEmpty) return null;
    return guardrails;
}

/** What one run of the Mission's Tasks may spend before it stops. */
export function MissionRunBudgetField({
    mission,
    onMissionChange,
}: {
    mission: Mission;
    onMissionChange: (mission: Mission) => void;
}) {
    const t = useTranslations('dashboard.missionDetail.runBudget');
    const locale = useLocale();
    const [pending, startSave] = useTransition();
    const storedCents = storedCapCents(mission);
    const cap = useMoneyDraft(capInputToCents, { ...RUN_BUDGET, initialCents: storedCents });
    useOutsideValue(storedCents, cap.changeCents);

    const askForAmount = () => {
        const [min, max] = [RUN_BUDGET.minCents, RUN_BUDGET.maxCents].map((cents) =>
            formatMoneyCents(cents, 'usd', locale, WITHOUT_EMPTY_CENTS),
        );
        toast.error(t('amountNeeded', { min, max }));
    };

    const saveCap = (capCents: number | null) => {
        startSave(async () => {
            try {
                const updated = await updateMissionAction(mission.id, {
                    guardrailsOverride: guardrailsWithCap(mission, capCents),
                });
                onMissionChange(updated);
                toast.success(t('saved'));
            } catch (err) {
                toast.error(readableErrorMessage(err, t('saveError')));
            }
        });
    };

    const save = () => {
        const typed = cap.readDraft();
        // The field itself asks which of the two amounts is meant.
        if (typed.kind === 'unclear') return;
        if (typed.kind === 'invalid') {
            askForAmount();
            return;
        }
        if (typed.kind === 'empty') {
            saveCap(null);
            return;
        }
        saveCap(typed.cents);
    };

    return (
        <div className="mt-4 space-y-3" data-testid="mission-run-budget">
            <MoneyField label={t('label')} draft={cap} />
            <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('hint')}</p>
            <Button
                type="button"
                size="sm"
                onClick={save}
                disabled={pending}
                data-testid="mission-run-budget-save"
            >
                {t('save')}
            </Button>
        </div>
    );
}
