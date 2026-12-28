'use client';

import { useTranslations } from 'next-intl';
import { ToolAccessCard } from '@/components/policy/ToolAccessCard';
import { useSettings } from './SettingsContext';

/** The tools every Agent of this Work may use. The same card at the level of an Organization is in its settings. */
export function ToolAccessSettings() {
    const t = useTranslations('dashboard.toolAccessCard');
    const { context } = useSettings();

    return (
        <ToolAccessCard
            scopeType="work"
            scopeId={context.work.id}
            title={t('title')}
            subtitle={t('workSubtitle')}
            testIdPrefix="work-tool-access"
        />
    );
}
