'use client';

import { useTranslations } from 'next-intl';
import type { InboxFilter } from '@/lib/hooks/use-agent-inbox';
import { cn } from '@/lib/utils/cn';

interface Props {
    value: InboxFilter;
    onChange: (filter: InboxFilter) => void;
}

const CHOICES = [
    { filter: 'all', textKey: 'list.all' },
    { filter: 'inbound', textKey: 'list.received' },
    { filter: 'outbound', textKey: 'list.sent' },
] as const;

const ACTIVE = 'bg-card dark:bg-card-primary-dark text-text dark:text-text-dark shadow-sm';
const INACTIVE =
    'text-text-muted dark:text-text-muted-dark hover:text-text-secondary dark:hover:text-text-secondary-dark';

/** Shows the messages of both directions, or only the received or the sent ones. */
export function AgentInboxFilter({ value, onChange }: Props) {
    const t = useTranslations('dashboard.agentsPage.agentInbox');
    return (
        <div
            role="group"
            aria-label={t('list.filter')}
            className="flex w-fit items-center gap-0.5 rounded-lg border border-border bg-surface p-0.5 dark:border-border-dark dark:bg-surface-dark"
        >
            {CHOICES.map(({ filter, textKey }) => {
                const isActive = value === filter;
                return (
                    <button
                        key={filter}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => onChange(filter)}
                        className={cn(
                            'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                            isActive && ACTIVE,
                            !isActive && INACTIVE,
                        )}
                    >
                        {t(textKey)}
                    </button>
                );
            })}
        </div>
    );
}
