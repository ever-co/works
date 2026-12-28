'use client';

import { useTranslations } from 'next-intl';
import type { PublishedAgentDto, PublishedAgentStatus } from '@ever-works/contracts/api';
import { cn } from '@/lib/utils/cn';

const STATUS_DOTS: Record<PublishedAgentStatus, string> = {
    working: 'bg-success',
    idle: 'bg-text-muted',
    paused: 'bg-warning',
};

/** Two letters for the Agent: a visitor gets no picture, and the board publishes no address of one. */
function initialsOf(name: string): string {
    const words = name.trim().split(/\s+/).filter(Boolean);
    const [first = '', second] = words;
    if (!second) return [...first].slice(0, 2).join('').toUpperCase();

    const letters = [[...first][0], [...second][0]];
    return letters.join('').toUpperCase();
}

export function PublishedAgents({ agents }: { agents: PublishedAgentDto[] }) {
    const t = useTranslations('share.agents');

    if (agents.length === 0) return null;

    return (
        <section aria-labelledby="published-agents" className="space-y-3">
            <h2
                id="published-agents"
                className="text-sm font-semibold text-text dark:text-text-dark"
            >
                {t('title')}
            </h2>
            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {agents.map((agent, index) => (
                    <li
                        key={`${index}-${agent.name}`}
                        className="flex items-center gap-3 rounded-lg border border-card-border dark:border-border-dark bg-card dark:bg-card-primary-dark px-3 py-2.5"
                    >
                        <span
                            aria-hidden="true"
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-concept-agents/20 bg-concept-agents/10 text-xs font-semibold text-concept-agents"
                        >
                            {initialsOf(agent.name)}
                        </span>
                        <div className="min-w-0 flex-1">
                            <p
                                dir="auto"
                                className="truncate text-sm font-medium text-text dark:text-text-dark"
                            >
                                {agent.name}
                            </p>
                            <p className="flex items-center gap-1.5 text-xs text-text-secondary dark:text-text-secondary-dark">
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        'h-1.5 w-1.5 shrink-0 rounded-full',
                                        STATUS_DOTS[agent.status],
                                    )}
                                />
                                <span>{t(agent.status)}</span>
                                {agent.inFlightCount > 0 && (
                                    <>
                                        <span aria-hidden="true">·</span>
                                        <span>{t('inFlight', { count: agent.inFlightCount })}</span>
                                    </>
                                )}
                            </p>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}
