'use client';

import { useCallback, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { browserApiFetch } from '@/lib/api/browser-api';
import { useRunTriggerLabel } from '@/components/runs/RunOutcomeBadge';
import type { AgentRunSessionStatus } from '@/lib/api/agents.shared';
import { useFailedAnswerText } from '@/lib/hooks/use-failed-answer-text';
import { TerminalPane } from './TerminalPane';
import { useDateTimeText } from '@/components/ui/show-datetime';

interface RunRow {
    id: string;
    status: AgentRunSessionStatus;
    triggerKind: string;
    createdAt: string;
    summary: string | null;
}

/**
 * Terminal tab client (streaming-terminal M7): a recent-run picker +
 * the live pane for the selected run. Runs are the session identity —
 * the run id IS the relay channel id, so picking a run attaches to
 * exactly that session (live) or its pinned exit state (dead).
 */
export function AgentTerminalClient({
    agentId,
    runs,
    initialRunId,
}: {
    agentId: string;
    runs: RunRow[];
    initialRunId: string | null;
}) {
    const t = useTranslations('dashboard.terminal');
    const tStatus = useTranslations('dashboard.agentsPage.sessions.status');
    const triggerLabel = useRunTriggerLabel();
    const dateTimeText = useDateTimeText();
    const failedAnswerText = useFailedAnswerText();
    const defaultRun = useMemo(() => {
        if (initialRunId && runs.some((r) => r.id === initialRunId)) return initialRunId;
        return runs[0]?.id ?? null;
    }, [initialRunId, runs]);
    const [selected, setSelected] = useState<string | null>(defaultRun);
    // `paneKey` remounts the pane after a successful start so the attach
    // re-runs against the session that now exists (previously the pane could
    // only ever attach to a channel nothing published to).
    const [paneKey, setPaneKey] = useState(0);
    const [starting, setStarting] = useState(false);
    const [startError, setStartError] = useState<string | null>(null);

    const startSession = useCallback(async () => {
        if (!selected || starting) return;
        setStarting(true);
        setStartError(null);
        try {
            const res = await browserApiFetch(
                `/api/agents/${agentId}/runs/${selected}/terminal/start`,
                {
                    method: 'POST',
                },
            );
            if (!res.ok) {
                // The API's 409 messages ("already live", "run has finished")
                // are the useful ones — surface them verbatim when present.
                const body: unknown = await res.json().catch(() => null);
                const text = failedAnswerText(
                    { status: res.status, body },
                    // Starting again is safe: the API refuses a second session for the run.
                    { fallback: t('startFailed'), changesNothing: true },
                );
                setStartError(text);
                return;
            }
            setPaneKey((k) => k + 1);
        } catch {
            setStartError(t('startFailed'));
        } finally {
            setStarting(false);
        }
    }, [agentId, selected, starting, t, failedAnswerText]);

    if (runs.length === 0) {
        return (
            <div className="p-8 text-center text-sm text-text-muted dark:text-text-muted-dark">
                {t('noRuns')}
            </div>
        );
    }

    return (
        <div className="flex flex-col h-full min-h-0 p-4 gap-3">
            <div className="flex flex-wrap items-center gap-2">
                <label
                    htmlFor="terminal-run-picker"
                    className="text-xs text-text-secondary dark:text-text-secondary-dark"
                >
                    {t('runPickerLabel')}
                </label>
                <select
                    id="terminal-run-picker"
                    data-testid="terminal-run-picker"
                    value={selected ?? ''}
                    onChange={(e) => setSelected(e.target.value || null)}
                    className="rounded-md border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark px-2 h-8 text-xs text-text dark:text-text-dark min-w-0 max-w-md"
                >
                    {runs.map((run) => (
                        <option key={run.id} value={run.id}>
                            {dateTimeText(run.createdAt)} · {triggerLabel(run.triggerKind)} ·{' '}
                            {tStatus(run.status)}
                        </option>
                    ))}
                </select>
                <button
                    type="button"
                    onClick={() => void startSession()}
                    disabled={!selected || starting}
                    data-testid="terminal-start-session"
                    className="ms-auto inline-flex items-center gap-1 rounded-md border border-border/60 dark:border-border-dark/60 px-2 h-8 text-xs text-text dark:text-text-dark hover:bg-card-hover dark:hover:bg-card-hover-dark disabled:opacity-50"
                >
                    {starting ? t('startingSession') : t('startSession')}
                </button>
            </div>
            {startError && (
                <p
                    role="alert"
                    data-testid="terminal-start-error"
                    className="text-xs text-red-600 dark:text-red-400"
                >
                    {startError}
                </p>
            )}
            {selected && (
                <div className="flex-1 min-h-0">
                    <TerminalPane
                        key={`${selected}:${paneKey}`}
                        agentId={agentId}
                        runId={selected}
                    />
                </div>
            )}
        </div>
    );
}
