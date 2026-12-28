'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ConnectionScopePresetId } from '@ever-works/contracts';
import { AccessLevelRows } from '@/components/agents/AccessLevelRows';
import {
    selectedAccessLevel,
    type AgentAccessLevelRow,
} from '@/components/agents/agent-access-levels.shared';
import type { ToolAccessResult } from '@/lib/tool-access';

interface Props {
    rows: AgentAccessLevelRow[];
    isBusy: boolean;
    onChoose: (providerId: string, preset: ConnectionScopePresetId) => Promise<ToolAccessResult>;
}

/** "Read only" or "Read and write" per provider, for every Agent below this level. */
export function ToolAccessLevels({ rows, isBusy, onChoose }: Props) {
    const t = useTranslations('dashboard.toolAccessCard.levels');
    const tLevels = useTranslations('dashboard.agentsPage.capabilities.accessLevels');
    const [busyProvider, setBusyProvider] = useState<string | null>(null);
    const [reapprovalProvider, setReapprovalProvider] = useState<string | null>(null);

    if (rows.length === 0) return null;

    const choose = async (row: AgentAccessLevelRow, preset: ConnectionScopePresetId) => {
        const isChosen = selectedAccessLevel(row) === preset;
        if (isBusy || isChosen) return;
        setBusyProvider(row.providerId);
        setReapprovalProvider(null);
        const result = await onChoose(row.providerId, preset);
        setBusyProvider(null);
        const needsReapproval = !result.success && result.reason === 'reapproval';
        if (needsReapproval) setReapprovalProvider(row.providerId);
    };

    return (
        <div>
            <h4 className="text-xs font-medium text-text dark:text-text-dark">
                {tLevels('title')}
            </h4>
            <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('hint')}</p>
            <div className="mt-2 rounded-md border border-card-border dark:border-border-secondary-dark">
                <AccessLevelRows
                    rows={rows}
                    busyProvider={busyProvider}
                    reapprovalProvider={reapprovalProvider}
                    isLocked={isBusy}
                    onChoose={(row, preset) => void choose(row, preset)}
                    blockedText={(rules) => t('blockedByRule', { rules })}
                />
            </div>
        </div>
    );
}
