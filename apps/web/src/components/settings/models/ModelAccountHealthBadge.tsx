'use client';

import { useTranslations } from 'next-intl';
import type { ModelAccountHealth, ModelAccountView } from '@ever-works/contracts';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import { cn } from '@/lib/utils/cn';

const MUTED =
    'border-border/60 dark:border-border-dark/60 text-text-muted dark:text-text-muted-dark';

const TONE_OF_HEALTH: Record<ModelAccountHealth, string> = {
    working: 'border-success/30 text-success',
    expiring: 'border-warning/30 text-warning',
    expired: 'border-danger/30 text-danger',
    invalid: 'border-danger/30 text-danger',
    paused: MUTED,
    unknown: MUTED,
};

export function ModelAccountHealthBadge({ account }: { account: ModelAccountView }) {
    const t = useTranslations('dashboard.settings.models');
    const dateTimeText = useDateTimeText();

    const text = (): string => {
        if (account.health === 'expiring') {
            const date = dateTimeText(account.credentialExpiresAt, SHORT_DATE);
            return date ? t('health.expiring', { date }) : t('health.expiringSoon');
        }
        const wasNeverChecked = account.health === 'unknown' && account.lastCheckedAt === null;
        if (wasNeverChecked) return t('health.notChecked');
        return t(`health.${account.health}`);
    };

    return (
        <span
            className={cn(
                'inline-flex shrink-0 rounded-full border px-2 py-0.5 text-xs',
                TONE_OF_HEALTH[account.health],
            )}
            data-testid={`model-account-health-${account.id}`}
            data-health={account.health}
        >
            {text()}
        </span>
    );
}
