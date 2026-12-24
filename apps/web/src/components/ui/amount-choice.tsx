'use client';

import { useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { formatMoneyCents } from '@/lib/utils/money';

interface AmountChoiceProps {
    choices: readonly number[];
    currency: string;
    disabled: boolean;
    onChoose: (cents: number) => void;
}

/** Below a field for an amount of money: asks which amount is meant and takes the one that is clicked. */
export function AmountChoice({ choices, currency, disabled, onChoose }: AmountChoiceProps) {
    const t = useTranslations('dashboard.settings.fleet.costCeiling');
    const locale = useLocale();
    const questionRef = useRef<HTMLDivElement>(null);

    // The scroll margin below brings along the field, which stands right above the question.
    useEffect(() => {
        questionRef.current?.scrollIntoView?.({ block: 'nearest' });
    }, [choices]);

    if (choices.length === 0) return null;

    return (
        <div
            ref={questionRef}
            role="alert"
            className="scroll-mt-28 space-y-2"
            data-testid="amount-choice"
        >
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
                        {formatMoneyCents(cents, currency, locale)}
                    </Button>
                ))}
            </div>
        </div>
    );
}
