'use client';

import { useLocale, useTranslations } from 'next-intl';
import { ValueChoice, type ChoiceProps } from '@/components/ui/value-choice';
import { numberText } from '@/lib/utils/typed-number';

/** Asks which number is meant, where the unit is not always money. */
export function NumberChoice(choice: ChoiceProps) {
    const t = useTranslations('common.ui');
    const locale = useLocale();
    return (
        <ValueChoice
            {...choice}
            question={t('whichNumber')}
            textOf={(value) => numberText(value, locale)}
            testId="number-choice"
        />
    );
}
