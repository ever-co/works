'use client';

import { useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { RailRefusalDto, RailRefusalGroupDto } from '@ever-works/contracts';
import { expandSafetyRefusalsAction } from '@/app/actions/settings/safety';
import { useDateTimeText, useRelativeTimeText } from '@/components/ui/show-datetime';
import { Link } from '@/i18n/navigation';
import { buildDecisionsHref } from '@/lib/api/inbox.shared';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';
import { reasonDetail, requestedTool, waitsInDecisions, type AgentOfLine } from './refusals.shared';
import { useSafetyNames } from './use-safety-names';

const LINK_STYLE = 'underline underline-offset-2 hover:text-text dark:hover:text-text-dark';
const QUIET_TEXT = 'text-xs text-text-muted dark:text-text-muted-dark';

/** One stop: which kind of work, what happened to it, why, and where to look further. */
export function RefusalRow({ stop, agent }: { stop: RailRefusalDto; agent: AgentOfLine }) {
    const t = useTranslations('dashboard.settings.safety');
    const tDecisions = useTranslations('dashboard.inbox.tabs');
    const names = useSafetyNames();
    const relativeTime = useRelativeTimeText();
    const dateTime = useDateTimeText();
    const tool = requestedTool(stop);
    const detail = reasonDetail(stop);

    return (
        <li className="space-y-1 px-4 py-3" data-testid={`refusal-${stop.id}`}>
            <RefusalHeading category={stop.category} railId={stop.railId}>
                <VerdictBadge verdict={stop.verdict} />
            </RefusalHeading>
            <p className="text-sm text-text dark:text-text-dark">{names.reason(stop.reasonCode)}</p>
            {detail && (
                <p className={cn(QUIET_TEXT, 'break-words')}>
                    <bdi>{detail}</bdi>
                </p>
            )}
            <p className={cn(QUIET_TEXT, 'flex flex-wrap gap-x-3 gap-y-1')}>
                <time dateTime={stop.createdAt} title={dateTime(stop.createdAt)}>
                    {relativeTime(stop.createdAt)}
                </time>
                <span>{names.rail(stop.railId)}</span>
                <AgentOfStop agent={agent} />
                {tool && (
                    <span className="break-all">
                        <bdi>{tool}</bdi>
                    </span>
                )}
                {stop.runId && (
                    <Link href={ROUTES.DASHBOARD_AGENT_SESSION(stop.runId)} className={LINK_STYLE}>
                        {t('refusals.openRun')}
                    </Link>
                )}
                {waitsInDecisions(stop) && (
                    <Link
                        href={buildDecisionsHref({ agentId: stop.agentId ?? undefined })}
                        className={LINK_STYLE}
                    >
                        {tDecisions('decisions')}
                    </Link>
                )}
            </p>
        </li>
    );
}

/** A day of the same stop over and over: one line with its number, opened on request. */
export function RefusalGroupRow({
    group,
    agent,
}: {
    group: RailRefusalGroupDto;
    agent: AgentOfLine;
}) {
    const t = useTranslations('dashboard.settings.safety');
    const names = useSafetyNames();
    const format = useFormatter();
    const [stops, setStops] = useState<RailRefusalDto[] | null>(null);
    const [isOpen, setIsOpen] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const day = format.dateTime(new Date(`${group.day}T00:00:00Z`), {
        dateStyle: 'medium',
        timeZone: 'UTC',
    });

    const readStops = async () => {
        setIsLoading(true);
        setError(null);
        const result = await expandSafetyRefusalsAction(group.collapseKey).catch(() => null);
        setIsLoading(false);
        if (!result?.success) {
            setError(result?.error ?? t('refusals.loadError'));
            return;
        }
        setStops(result.data);
        setIsOpen(true);
    };

    const toggle = () => {
        if (isOpen) {
            setIsOpen(false);
            return;
        }
        if (stops) {
            setIsOpen(true);
            return;
        }
        void readStops();
    };

    return (
        <li className="px-4 py-3" data-testid={`refusal-group-${group.collapseKey}`}>
            <RefusalHeading category={group.category} railId={group.railId} />
            <p className="mt-1 text-sm text-text dark:text-text-dark">
                {t('refusals.many', { count: group.count, day })}
            </p>
            <p className={QUIET_TEXT}>{t('refusals.manyHint')}</p>
            <p className={cn(QUIET_TEXT, 'mt-1 flex flex-wrap gap-x-3 gap-y-1')}>
                <span>{names.rail(group.railId)}</span>
                <AgentOfStop agent={agent} />
                <button
                    type="button"
                    onClick={toggle}
                    disabled={isLoading}
                    aria-expanded={isOpen}
                    className={cn(LINK_STYLE, 'cursor-pointer disabled:opacity-50')}
                >
                    {isOpen ? t('refusals.hideStops') : t('refusals.showStops')}
                </button>
            </p>
            {error && (
                <p role="alert" className="mt-2 text-sm text-danger">
                    {error}
                </p>
            )}
            {isOpen && stops && (
                <ul className="mt-2 divide-y divide-border rounded-md border border-border dark:divide-border-dark dark:border-border-dark">
                    {stops.map((stop) => (
                        <RefusalRow key={stop.id} stop={stop} agent={agent} />
                    ))}
                </ul>
            )}
            {isOpen && stops && stops.length < group.count && (
                <p className={cn(QUIET_TEXT, 'mt-2')}>
                    {t('refusals.newestStops', { shown: stops.length, count: group.count })}
                </p>
            )}
        </li>
    );
}

/** The Agent by its name, which leads to it for a person who may open it. */
function AgentOfStop({ agent }: { agent: AgentOfLine }) {
    const t = useTranslations('dashboard.settings.safety.refusals');
    if (agent.kind === 'none') return null;
    if (agent.kind === 'deleted') return <span>{t('deletedAgent')}</span>;
    if (agent.kind === 'named' && !agent.canOpen) return <bdi>{agent.name}</bdi>;
    const label = agent.kind === 'named' ? <bdi>{agent.name}</bdi> : t('openAgent');
    return (
        <Link href={ROUTES.DASHBOARD_AGENT(agent.id)} className={LINK_STYLE}>
            {label}
        </Link>
    );
}

function RefusalHeading({
    category,
    railId,
    children,
}: Pick<RailRefusalGroupDto, 'category' | 'railId'> & { children?: ReactNode }) {
    const names = useSafetyNames();
    const title = category ? names.category(category) : names.rail(railId);

    return (
        <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-text dark:text-text-dark">{title}</span>
            {children}
        </div>
    );
}

function VerdictBadge({ verdict }: Pick<RailRefusalDto, 'verdict'>) {
    const t = useTranslations('dashboard.settings.safety.refusals');
    const isHeld = verdict === 'held';
    return (
        <span
            className={cn(
                'rounded-full px-2 py-0.5 text-xs',
                isHeld
                    ? 'bg-warning/10 text-warning'
                    : 'bg-surface-secondary text-text-muted dark:bg-surface-secondary-dark dark:text-text-muted-dark',
            )}
        >
            {isHeld ? t('held') : t('refused')}
        </span>
    );
}
