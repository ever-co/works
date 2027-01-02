'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Brain, Loader2 } from 'lucide-react';
import { useDateTimeText } from '@/components/ui/show-datetime';
import { cn } from '@/lib/utils/cn';

/**
 * Agent memory on the global Memory page.
 *
 * This is the half of "Memory" that is NOT a knowledge base. Memory is
 * the container: uploaded documents and originals on one side, what the
 * agents themselves remember on the other. Until now the page only
 * showed the first half, which made "Memory" and "KB" look like synonyms.
 *
 * Read-only by design. Sessions are opened, written and closed by agents
 * during runs; a person browsing this page should be able to see that
 * history without being able to mutate it as a side effect of looking.
 *
 * Agent memory is plugin-backed and often not configured, so this does
 * NOT hide itself when unavailable — unlike the chat mic, where a dead
 * control is worse than none. Here the absence is the answer to a
 * question the user is actually asking ("what do my agents remember?"),
 * so it says what is missing instead, and an error as an error.
 */

interface AgentMemorySession {
    readonly id: string;
    readonly startedAt: string;
    readonly endedAt?: string;
    readonly metadata?: Record<string, unknown>;
}

interface Availability {
    readonly available: boolean;
    readonly message?: string;
    /** Null when a provider is loaded and none is set up for this person or Work. */
    readonly activeProvider?: { id?: string; name?: string } | null;
    /** The API could not read the provider, so its null does not mean "none". */
    readonly providerUnknown?: boolean;
}

/** Why there is no list of sessions, apart from there being none. */
type Problem = 'failed' | 'notSetUp' | 'cannotList';

function askApi(path: string, query: URLSearchParams): Promise<Response> {
    const search = query.toString();
    let address = `/api/agent-memory/${path}`;
    if (search) address += `?${search}`;
    // eslint-disable-next-line no-restricted-syntax -- EW-790 ok
    return fetch(address, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
    });
}

/** A provider without a list of sessions answers 404 and names the operation it lacks. */
async function problemOf(res: Response): Promise<Problem> {
    if (res.status !== 404) return 'failed';
    const body = (await res.json().catch(() => null)) as { operation?: string } | null;
    if (body?.operation === 'listSessions') return 'cannotList';
    return 'failed';
}

export function AgentMemoryPanel({
    workId,
    compact = false,
}: {
    /**
     * Narrow the sessions to one Work. Omitted on `/memory`, where the
     * question is org-wide. The API asserts Work access when this is
     * present, so passing it never widens what the caller can see.
     */
    readonly workId?: string;
    /**
     * Drop the card chrome. The Work workbench renders this inside an
     * existing bordered tree column, where a second border reads as a
     * nested card.
     */
    readonly compact?: boolean;
} = {}) {
    const t = useTranslations('dashboard.memoryPage.agentMemory');
    const tNavigation = useTranslations('dashboard.sidebar.navigation');
    const tUi = useTranslations('common.ui');
    const dateTimeText = useDateTimeText();
    const [availability, setAvailability] = useState<Availability | null>(null);
    const [sessions, setSessions] = useState<AgentMemorySession[]>([]);
    const [loading, setLoading] = useState(true);
    const [problem, setProblem] = useState<Problem | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setProblem(null);
        setSessions([]);
        try {
            const scope = new URLSearchParams();
            if (workId) scope.set('workId', workId);
            const availRes = await askApi('check-availability', scope);
            if (!availRes.ok) throw new Error(`HTTP ${availRes.status}`);
            const avail = (await availRes.json()) as Availability;
            setAvailability(avail);

            // Only ask for sessions when a provider can answer —
            // otherwise the upstream call fails in a way that says nothing
            // the availability check has not already said better.
            if (!avail.available) return;
            const notSetUp = avail.activeProvider === null && !avail.providerUnknown;
            if (notSetUp) {
                setProblem('notSetUp');
                return;
            }

            scope.set('limit', '20');
            const res = await askApi('sessions', scope);
            if (!res.ok) {
                setProblem(await problemOf(res));
                return;
            }
            const body = (await res.json()) as { sessions?: AgentMemorySession[] };
            setSessions(body.sessions ?? []);
        } catch (err) {
            // A transient failure leaves the rest of the Memory page fully usable.
            console.error('Failed to load the agent memory sessions:', err);
            setProblem('failed');
        } finally {
            setLoading(false);
        }
    }, [workId]);

    useEffect(() => {
        void load();
    }, [load]);

    return (
        <div
            data-testid="agent-memory-panel"
            className={cn(
                'flex flex-col gap-3',
                !compact && [
                    'rounded-lg border p-4',
                    'bg-card dark:bg-card-primary-dark',
                    'border-card-border dark:border-white/9',
                ],
            )}
        >
            <div className="flex items-center gap-2">
                <Brain
                    className="w-4 h-4 text-text-muted dark:text-text-muted-dark shrink-0"
                    strokeWidth={1.5}
                />
                <span className="text-sm font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </span>
                {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />}
            </div>
            <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('subtitle')}</p>

            {!loading && availability && !availability.available && (
                <p
                    data-testid="agent-memory-unavailable"
                    className="text-xs text-text-muted dark:text-text-muted-dark"
                >
                    {t('unavailable')}
                    {/* An unreadable answer has no message: then nothing says that a plugin is missing. */}
                    {availability.message && (
                        <> {t('unavailableHint', { plugins: tNavigation('plugins') })}</>
                    )}
                </p>
            )}

            {!loading && problem === 'notSetUp' && (
                <p
                    data-testid="agent-memory-not-set-up"
                    className="text-xs text-text-muted dark:text-text-muted-dark"
                >
                    {t('notSetUp', { plugins: tNavigation('plugins') })}
                </p>
            )}

            {!loading && problem === 'cannotList' && (
                <p
                    data-testid="agent-memory-no-list"
                    className="text-xs text-text-muted dark:text-text-muted-dark"
                >
                    {t('cannotList', { provider: availability?.activeProvider?.name ?? '' })}
                </p>
            )}

            {!loading && problem === 'failed' && (
                <p
                    data-testid="agent-memory-error"
                    role="status"
                    className="text-xs text-red-600 dark:text-red-400"
                >
                    {tUi('listLoadFailed')}
                </p>
            )}

            {!loading && !problem && availability?.available && sessions.length === 0 && (
                <p
                    data-testid="agent-memory-empty"
                    className="text-xs text-text-muted dark:text-text-muted-dark"
                >
                    {t('empty')}
                </p>
            )}

            {sessions.length > 0 && (
                <ul className="flex flex-col divide-y divide-card-border dark:divide-white/9">
                    {sessions.map((session) => (
                        <li
                            key={session.id}
                            data-testid="agent-memory-session"
                            className="flex items-center justify-between gap-3 py-2"
                        >
                            <span className="truncate text-sm text-text dark:text-text-dark">
                                {dateTimeText(session.startedAt)}
                            </span>
                            <span className="text-xs text-text-muted dark:text-text-muted-dark shrink-0">
                                {session.endedAt ? t('closed') : t('open')}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
