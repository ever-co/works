'use client';

import type { Dispatch } from 'react';
import { useTranslations } from 'next-intl';
import type { AgentRunTimeLimitDefaults } from '@ever-works/contracts';
import { NumberInput } from '@/components/ui/number-input';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { useTimeLimitText } from '@/lib/hooks/use-time-limit-text';

interface Props {
    minutes: FieldNumber;
    defaults: AgentRunTimeLimitDefaults;
    onChange: Dispatch<FieldNumber>;
}

/** How long a run of the Agent may take. Empty is the default, which the hint names. */
export function AgentTimeLimitField({ minutes, defaults, onChange }: Props) {
    const t = useTranslations('dashboard.agentsPage.settings.form');
    const limitText = useTimeLimitText();

    return (
        <div className="space-y-2">
            <NumberInput
                label={t('timeLimit')}
                variant="form"
                min={1}
                max={240}
                staysInside
                placeholder={t('timeLimitDefault')}
                value={minutes}
                onChange={onChange}
            />
            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                {t('timeLimitHint', {
                    scheduled: limitText(defaults.scheduledSeconds),
                    task: limitText(defaults.taskSeconds),
                })}
            </p>
        </div>
    );
}
