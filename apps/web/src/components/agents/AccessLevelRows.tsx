'use client';

import { useTranslations } from 'next-intl';
import type { ConnectionScopePresetId } from '@ever-works/contracts';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import {
    blockingRules,
    describeAccessLevel,
    selectedAccessLevel,
    type AgentAccessLevelRow,
} from './agent-access-levels.shared';

interface Props {
    rows: AgentAccessLevelRow[];
    busyProvider: string | null;
    reapprovalProvider: string | null;
    /** Something else on the page is being saved, so a choice has to wait. */
    isLocked?: boolean;
    onChoose: (row: AgentAccessLevelRow, preset: ConnectionScopePresetId) => void;
    /** Says which level owns the rule that stands in the way: an Agent, a Work or an Organization. */
    blockedText: (rules: string) => string;
}

/**
 * The provider rows of the access levels ("Read only" / "Read and write"),
 * shared by the Agent's Capabilities tab and the Tool access card of a Work
 * and an Organization. Saving is the caller's part.
 */
export function AccessLevelRows({
    rows,
    busyProvider,
    reapprovalProvider,
    isLocked = false,
    onChoose,
    blockedText,
}: Props) {
    const t = useTranslations('dashboard.agentsPage.capabilities.accessLevels');
    const isWaiting = isLocked || busyProvider !== null;

    return (
        <div className="divide-y divide-border/40 dark:divide-border-dark/40">
            {rows.map((row) => {
                const selected = selectedAccessLevel(row);
                const hint = describeAccessLevel(row);
                const busy = busyProvider === row.providerId;
                const blocked = blockingRules(row);
                return (
                    <article
                        key={row.providerId}
                        className="p-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"
                        data-testid={`capabilities-access-level-${row.providerId}`}
                    >
                        <div className="min-w-0">
                            <div className="text-sm text-text dark:text-text-dark">
                                {row.providerName}
                            </div>
                            <p
                                className="mt-0.5 text-xs text-text-muted dark:text-text-muted-dark"
                                data-testid={`capabilities-access-level-hint-${row.providerId}`}
                            >
                                {hint.kind === 'unavailable'
                                    ? t('unavailable')
                                    : hint.kind === 'narrowed'
                                      ? t('narrowed', {
                                            level: hint.effective
                                                ? t(`levels.${hint.effective}`)
                                                : t('none'),
                                            scope: t(`scopes.${hint.scope}`),
                                        })
                                      : t(`levelHints.${hint.level}`)}
                            </p>
                            {blocked.length > 0 && (
                                <p
                                    className="mt-1 text-xs text-warning"
                                    role="status"
                                    data-testid={`capabilities-access-level-blocked-${row.providerId}`}
                                >
                                    {blockedText(blocked.join(', '))}
                                </p>
                            )}
                            {reapprovalProvider === row.providerId && (
                                <p
                                    className="mt-1 text-xs text-warning"
                                    role="status"
                                    data-testid={`capabilities-access-level-reapproval-${row.providerId}`}
                                >
                                    {t('reapproval', { provider: row.providerName })}{' '}
                                    <Link
                                        href={ROUTES.DASHBOARD_PLUGINS}
                                        className="text-primary hover:underline"
                                    >
                                        {t('reapprovalLink')}
                                    </Link>
                                </p>
                            )}
                        </div>
                        <div
                            role="radiogroup"
                            aria-label={t('pickerLabel', { provider: row.providerName })}
                            className="inline-flex shrink-0 self-start rounded-lg border border-border/60 dark:border-border-dark/60 p-0.5"
                        >
                            {row.presets.map((preset) => {
                                const checked = selected === preset;
                                return (
                                    <button
                                        key={preset}
                                        type="button"
                                        role="radio"
                                        aria-checked={checked}
                                        disabled={isWaiting || row.state === null}
                                        onClick={() => onChoose(row, preset)}
                                        className={
                                            checked
                                                ? 'px-3 py-1 text-xs rounded-md bg-primary text-white dark:bg-white dark:text-gray-900'
                                                : 'px-3 py-1 text-xs rounded-md text-text dark:text-text-dark hover:bg-muted/40 disabled:opacity-50'
                                        }
                                        data-testid={`capabilities-access-level-${row.providerId}-${preset}`}
                                    >
                                        {busy && !checked ? '…' : t(`levels.${preset}`)}
                                    </button>
                                );
                            })}
                        </div>
                    </article>
                );
            })}
        </div>
    );
}
