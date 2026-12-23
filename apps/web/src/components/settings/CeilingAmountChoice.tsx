'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { formatCeilingCents } from './fleet-cost-ceiling.shared';

interface CeilingAmountChoiceProps {
    choices: readonly number[];
    disabled: boolean;
    onChoose: (cents: number) => void;
}

/** Below a cost ceiling field: asks which amount is meant and saves the one that is clicked. */
export function CeilingAmountChoice({ choices, disabled, onChoose }: CeilingAmountChoiceProps) {
    const t = useTranslations('dashboard.settings.fleet.costCeiling');
    const locale = useLocale();
    if (choices.length === 0) return null;

    return (
        <div role="alert" className="space-y-2" data-testid="fleet-cost-ceiling-choice">
            <p className="text-sm text-text dark:text-text-dark">{t('whichAmount')}</p>
            <div className="flex flex-wrap gap-2">
                {choices.map((cents) => (
                    <Button
                        key={cents}
                        size="sm"
                        variant="secondary"
                        disabled={disabled}
                        onClick={() => onChoose(cents)}
                    >
                        {formatCeilingCents(cents, locale)}
                    </Button>
                ))}
            </div>
        </div>
    );
}
