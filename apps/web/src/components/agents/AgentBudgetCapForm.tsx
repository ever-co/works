'use client';

import { useState, type Dispatch } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { setAgentBudgetCapAction } from '@/app/actions/agents';
import { AmountChoice } from '@/components/ui/amount-choice';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { AgentBudgetSnapshot } from '@/lib/api/agents';
import { useMoneyDraft } from '@/lib/hooks/use-money-draft';
import { moneyDraftText } from '@/lib/utils/typed-money';
import { capInputToCents, hasSign, isNegativeInput, isSignKey } from './agent-budget-cap';

interface Props {
    agentId: string;
    snapshot: AgentBudgetSnapshot;
    onSaved: Dispatch<AgentBudgetSnapshot>;
}

type SuccessKey = 'capSaved' | 'capRemoved';

/** Sets or removes the Agent's spending cap (`PUT /agents/:id/budget`) on the Budgets tab. */
export function AgentBudgetCapForm({ agentId, snapshot, onSaved }: Props) {
    const t = useTranslations('dashboard.agentsPage.budgets');
    const locale = useLocale();
    const cap = useMoneyDraft(capInputToCents, {
        currency: snapshot.currency,
        initialCents: snapshot.capCents,
        minCents: 0,
    });
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const hasCap = snapshot.capCents !== null;
    const interval = snapshot.intervalUnit ?? 'month';

    const submit = async (capCents: number | null, successKey: SuccessKey) => {
        setSaving(true);
        try {
            const result = await setAgentBudgetCapAction(agentId, capCents);
            if (!result.ok) {
                toast.error(result.message || t('capSaveFailed'));
                return;
            }
            cap.changeCents(result.budget.capCents);
            onSaved(result.budget);
            toast.success(t(successKey));
        } catch {
            toast.error(t('capSaveFailed'));
        } finally {
            setSaving(false);
        }
    };

    const handleSave = () => {
        setError(null);
        const typed = cap.readDraft();
        if (typed.kind === 'unclear') return;
        if (typed.kind !== 'amount') {
            setError(t('capInvalid'));
            return;
        }
        void submit(typed.cents, 'capSaved');
    };

    const chooseAmount = (cents: number) => {
        cap.changeCents(cents);
        void submit(cents, 'capSaved');
    };

    const handleRemove = () => {
        setError(null);
        void submit(null, 'capRemoved');
    };

    return (
        <div className="border-t border-border/60 dark:border-border-dark/60 pt-4 space-y-2">
            <div className="flex flex-wrap items-end gap-3">
                <div className="w-44">
                    <Input
                        label={t('capLabel', { interval, currency: snapshot.currency })}
                        variant="form"
                        {...cap.field}
                        onStep={cap.step}
                        className="rtl:pr-4 rtl:pl-8 rtl:text-right"
                        placeholder={moneyDraftText(5000, locale)}
                        onKeyDown={(event) => {
                            if (isSignKey(event.key)) {
                                event.preventDefault();
                                return;
                            }
                            cap.field.onKeyDown(event);
                        }}
                        onPaste={(event) => {
                            if (hasSign(event.clipboardData.getData('text'))) {
                                event.preventDefault();
                            }
                        }}
                        onChange={(event) => {
                            const value = event.target.value;
                            if (isNegativeInput(value)) {
                                return;
                            }
                            cap.changeDraft(value);
                        }}
                        disabled={saving}
                        aria-invalid={error !== null}
                        data-testid="agent-budget-cap-input"
                    />
                </div>
                <Button
                    size="md"
                    onClick={handleSave}
                    loading={saving}
                    data-testid="agent-budget-cap-save"
                >
                    {t('saveCap')}
                </Button>
                {hasCap && (
                    <Button
                        variant="ghost"
                        size="md"
                        onClick={handleRemove}
                        disabled={saving}
                        data-testid="agent-budget-cap-remove"
                    >
                        {t('removeCap')}
                    </Button>
                )}
            </div>
            <AmountChoice
                choices={cap.choices}
                currency={snapshot.currency}
                disabled={saving}
                onChoose={chooseAmount}
            />
            {error && (
                <p role="alert" className="text-xs text-danger">
                    {error}
                </p>
            )}
            <p className="text-[11px] text-text-muted dark:text-text-muted-dark">{t('capHint')}</p>
        </div>
    );
}
