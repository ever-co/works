'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import type { AgentCapabilitiesPayload, ConnectionScopePresetId } from '@ever-works/contracts';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { setAgentAccessLevelAction } from '@/app/actions/agent-capabilities';
import { AccessLevelRows } from './AccessLevelRows';
import {
    composeAgentAccessLevels,
    selectedAccessLevel,
    type AgentAccessLevelRow,
} from './agent-access-levels.shared';

interface Props {
    agentId: string;
    /**
     * Server-read rows. When the page hands in a new array (it re-reads them
     * after the per-tool switches rewrite the grant row), the section adopts it.
     */
    rows: AgentAccessLevelRow[];
    /** The per-tool switches read the same grant row, so they refresh from this. */
    onCapabilitiesChange: (capabilities: AgentCapabilitiesPayload) => void;
    /** Outer `<section>` class — the Capabilities page owns the card style. */
    className?: string;
}

/**
 * Capabilities tab — Access levels section (AW-15).
 *
 * "Read only" or "Read and write", per provider whose plugin declares the
 * levels, for THIS agent. A choice is written onto the agent's existing
 * tool-grant row (as deny patterns), so it narrows exactly the way the
 * per-tool switches above do and binds on the agent's next tool call.
 *
 * The picker is never optimistic: widening can be refused (a parent scope
 * denies it, or the provider needs the owner to re-approve), so the chosen
 * option only moves once the server has answered with the stored level.
 */
export function AgentAccessLevelsSection({
    agentId,
    rows,
    onCapabilitiesChange,
    className,
}: Props) {
    const t = useTranslations('dashboard.agentsPage.capabilities.accessLevels');
    const tSettings = useTranslations('dashboard.agentsPage.settings.toast');
    const [items, setItems] = useState(() => composeAgentAccessLevels(rows));
    // `rows` is re-read by the page whenever something else rewrote the same
    // grant row (a per-tool switch, "Reset to inherited"): adopt the fresh
    // rows, or `requested`, `effective` and the blocked note go stale.
    const [sourceRows, setSourceRows] = useState(rows);
    if (sourceRows !== rows) {
        setSourceRows(rows);
        setItems(composeAgentAccessLevels(rows));
    }
    const [busyProvider, setBusyProvider] = useState<string | null>(null);
    const [reapprovalProvider, setReapprovalProvider] = useState<string | null>(null);
    const [, startTransition] = useTransition();

    if (items.length === 0) return null;

    const choose = (row: AgentAccessLevelRow, preset: ConnectionScopePresetId) => {
        if (busyProvider !== null || selectedAccessLevel(row) === preset) return;
        setBusyProvider(row.providerId);
        setReapprovalProvider(null);
        startTransition(() => {
            void (async () => {
                try {
                    const result = await setAgentAccessLevelAction(agentId, row.providerId, preset);
                    if (result.success) {
                        setItems((previous) =>
                            previous.map((item) =>
                                item.providerId === row.providerId
                                    ? { ...item, state: result.state }
                                    : item,
                            ),
                        );
                        onCapabilitiesChange(result.capabilities);
                        toast.success(t('saved', { provider: row.providerName }));
                    } else if (result.reason === 'reapproval') {
                        setReapprovalProvider(row.providerId);
                    } else {
                        toast.error(result.error);
                    }
                } catch (error) {
                    toast.error(readableErrorMessage(error, tSettings('saveFailed')));
                } finally {
                    setBusyProvider(null);
                }
            })();
        });
    };

    return (
        <section className={className} data-testid="capabilities-access-levels-section">
            <div className="p-4 border-b border-border/40 dark:border-border-dark/40">
                <h3 className="text-sm font-medium text-text dark:text-text-dark flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-primary" />
                    {t('title')}
                </h3>
                <p className="text-xs text-text-muted dark:text-text-muted-dark mt-1 max-w-2xl">
                    {t('description')}
                </p>
            </div>
            <AccessLevelRows
                rows={items}
                busyProvider={busyProvider}
                reapprovalProvider={reapprovalProvider}
                onChoose={choose}
                blockedText={(rules) => t('blockedByExistingRule', { rules })}
            />
            <p className="px-4 pb-4 pt-2 text-[11px] text-text-muted dark:text-text-muted-dark">
                {t('appliesNext')}
            </p>
        </section>
    );
}
