'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { CollapsibleCard } from '@/components/ui/collapsible-card';
import type { AgentContextLoad, AgentContextSectionName } from '@/lib/api/agents';
import { LoadMeter } from './LoadMeter';

/**
 * Everything an Agent reads in a scheduled run, section by section (AW-07, FR-46). Closed it
 * shows how full the whole is; open it names each section with its own limit.
 */
export function AgentContextReport({
    load,
    failed,
    onRetry,
}: {
    load: AgentContextLoad | null;
    failed: boolean;
    onRetry: () => void;
}) {
    const t = useTranslations('dashboard.agentsPage.instructionLoad');

    if (failed) {
        return (
            <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-4 py-3 text-xs dark:border-border-dark"
            >
                <span className="min-w-0 text-text-secondary dark:text-text-secondary-dark">
                    {t('loadFailed')}
                </span>
                <Button size="sm" variant="secondary" onClick={onRetry}>
                    {t('retry')}
                </Button>
            </div>
        );
    }
    if (!load) {
        return (
            <p
                role="status"
                className="rounded-lg border border-border px-4 py-3 text-xs text-text-muted dark:border-border-dark dark:text-text-muted-dark"
            >
                {t('loading')}
            </p>
        );
    }

    return (
        <CollapsibleCard
            header={<LoadMeter label={t('everything')} use={load.total} />}
            headerClassName="pe-3"
        >
            <div className="space-y-4 px-5 py-4">
                <SectionList load={load} />
                <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('measured')}</p>
            </div>
        </CollapsibleCard>
    );
}

function SectionList({ load }: { load: AgentContextLoad }) {
    const t = useTranslations('dashboard.agentsPage.instructionLoad');
    const nameOf = (name: AgentContextSectionName) => t(`sections.${name}`);
    const filled = load.sections.filter((section) => section.usedTokens > 0);
    const empty = load.sections.filter((section) => section.usedTokens === 0);

    if (filled.length === 0) {
        return (
            <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                {t('nothing')}
            </p>
        );
    }

    return (
        <>
            <ul
                className="grid gap-x-8 gap-y-3 md:grid-cols-2"
                data-testid="agent-context-sections"
            >
                {filled.map((section) => (
                    <li key={section.name} className="min-w-0">
                        <LoadMeter label={nameOf(section.name)} use={section} />
                        {section.name === 'skills' && load.skills.skipped.length > 0 ? (
                            <p className="mt-1 break-words text-xs text-text-secondary dark:text-text-secondary-dark">
                                {t('skillsLeftOut', { names: load.skills.skipped.join(', ') })}
                            </p>
                        ) : null}
                    </li>
                ))}
            </ul>
            {empty.length > 0 ? (
                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                    {t('empty', { names: empty.map(({ name }) => nameOf(name)).join(', ') })}
                </p>
            ) : null}
        </>
    );
}
