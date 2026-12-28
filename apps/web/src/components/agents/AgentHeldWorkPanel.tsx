'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Play } from 'lucide-react';
import {
    AGENT_RESUME_PROMOTION_BUDGET,
    type AgentHeldWorkDto,
    type AgentHeldWorkItemDto,
} from '@ever-works/contracts';
import { listAgentHeldAction } from '@/app/actions/agents';
import { Button } from '@/components/ui/button';
import { useRelativeTimeText } from '@/components/ui/show-datetime';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';

const KIND_KEY = {
    task: 'kindTask',
    chat: 'kindChat',
    email: 'kindEmail',
    other: 'kindOther',
} as const satisfies Record<AgentHeldWorkItemDto['kind'], string>;

interface Props {
    agent: { id: string; name: string };
    /** From the live status: the list is read again when it changes. */
    heldCount: number;
    /** `false` = it was resumed, and these did not start with that resume. */
    isStopped: boolean;
    onResume: () => void;
    isResuming: boolean;
}

/** What waits for a resume, in the order a resume lets it through. */
export function AgentHeldWorkPanel({ agent, heldCount, isStopped, onResume, isResuming }: Props) {
    const t = useTranslations('dashboard.agentsPage.held');
    const title = isStopped ? t('title', { name: agent.name }) : t('leftTitle');
    const [held, setHeld] = useState<AgentHeldWorkDto | null>(null);
    const [hasFailed, setHasFailed] = useState(false);

    const load = useCallback(async () => {
        const next = await listAgentHeldAction(agent.id).catch(() => null);
        setHasFailed(next === null);
        if (next !== null) setHeld(next);
    }, [agent.id]);

    useEffect(() => {
        void load();
    }, [load, heldCount]);

    return (
        <section
            className="mt-4 rounded-lg border border-border/60 dark:border-border-dark/60 bg-surface-secondary/40 dark:bg-surface-secondary-dark/40 p-4"
            aria-label={title}
            data-testid="agent-held-work"
        >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-medium text-text dark:text-text-dark break-words">
                    {title}
                </h3>
                {held ? (
                    <span className="text-xs text-text-muted dark:text-text-muted-dark">
                        {t('count', { count: held.total })}
                    </span>
                ) : null}
            </div>
            {hasFailed ? (
                <div className="mt-3 flex flex-wrap items-center gap-2" role="alert">
                    <p className="text-xs text-danger">{t('loadFailed')}</p>
                    <Button variant="secondary" size="sm" onClick={() => void load()}>
                        {t('retry')}
                    </Button>
                </div>
            ) : null}
            {held === null && !hasFailed ? (
                <p className="mt-3 text-xs text-text-muted dark:text-text-muted-dark">
                    {t('loading')}
                </p>
            ) : null}
            {held ? <HeldWorkList held={held} /> : null}
            {isStopped || !held || held.total === 0 ? null : (
                <p className="mt-3 text-xs text-text-secondary dark:text-text-secondary-dark">
                    {t('leftExplainer', { name: agent.name })}
                </p>
            )}
            {isStopped && held && held.total > 0 ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <p className="min-w-0 flex-1 basis-56 text-xs text-text-secondary dark:text-text-secondary-dark">
                        {t('explainer')}
                        {held.total > AGENT_RESUME_PROMOTION_BUDGET ? (
                            <> {t('limit', { count: AGENT_RESUME_PROMOTION_BUDGET })}</>
                        ) : null}
                    </p>
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={onResume}
                        loading={isResuming}
                        data-testid="agent-held-resume"
                    >
                        <Play className="h-3.5 w-3.5" aria-hidden />
                        {t('resume')}
                    </Button>
                </div>
            ) : null}
        </section>
    );
}

function HeldWorkList({ held }: { held: AgentHeldWorkDto }) {
    const t = useTranslations('dashboard.agentsPage.held');
    if (held.items.length === 0) {
        return (
            <p className="mt-3 text-xs text-text-muted dark:text-text-muted-dark">{t('empty')}</p>
        );
    }
    const hiddenCount = held.total - held.items.length;
    return (
        <ul className="mt-3 divide-y divide-border/60 dark:divide-border-dark/60">
            {held.items.map((item) => (
                <HeldWorkRow key={item.runId} item={item} />
            ))}
            {hiddenCount > 0 ? (
                <li className="py-2 text-xs text-text-muted dark:text-text-muted-dark">
                    {t('more', { count: hiddenCount })}
                </li>
            ) : null}
        </ul>
    );
}

function HeldWorkRow({ item }: { item: AgentHeldWorkItemDto }) {
    const t = useTranslations('dashboard.agentsPage.held');
    const relativeTimeText = useRelativeTimeText();
    const heldAt = relativeTimeText(item.heldAt);
    const title = item.title ?? t('untitled');

    return (
        <li className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-xs">
            <span className="shrink-0 text-text-muted dark:text-text-muted-dark">
                {t(KIND_KEY[item.kind])}
            </span>
            <span
                dir="auto"
                className="min-w-0 flex-1 basis-40 break-words text-text dark:text-text-dark"
            >
                {item.taskId ? (
                    <Link
                        href={ROUTES.DASHBOARD_TASK(item.taskId)}
                        className="font-medium hover:underline"
                    >
                        {title}
                    </Link>
                ) : (
                    title
                )}
            </span>
            {heldAt ? (
                <span className="text-text-muted dark:text-text-muted-dark">
                    {t('heldSince', { time: heldAt })}
                </span>
            ) : null}
        </li>
    );
}
