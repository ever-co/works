import { useId } from 'react';
import { useTranslations } from 'next-intl';
import type { AgentScorecardSource } from '@/lib/api/agents';

const BY_HAND = 'by-hand';

const SOURCE_LABEL_KEYS = {
    'runs-completed': 'runsCompleted',
    'tasks-done': 'tasksDone',
    'prs-merged': 'prsMerged',
} as const satisfies Record<AgentScorecardSource, string>;

const SOURCES = Object.keys(SOURCE_LABEL_KEYS) as AgentScorecardSource[];

interface ScorecardSourceFieldProps {
    value: AgentScorecardSource | null;
    className: string;
    onChange: (value: AgentScorecardSource | null) => void;
}

/** Where the number of one metric comes from: a person, or a count of the Agent's work. */
export function ScorecardSourceField({ value, className, onChange }: ScorecardSourceFieldProps) {
    const t = useTranslations('dashboard.agentsPage.scorecardCount');
    const id = useId();
    const hintId = useId();

    const pick = (picked: string) => {
        const source = SOURCES.find((candidate) => candidate === picked);
        onChange(source ?? null);
    };

    return (
        <div className="space-y-1.5 sm:max-w-xs">
            <label htmlFor={id} className="block text-xs font-medium text-text dark:text-text-dark">
                {t('source')}
            </label>
            <select
                id={id}
                className={className}
                value={value ?? BY_HAND}
                aria-describedby={value ? hintId : undefined}
                onChange={(event) => pick(event.target.value)}
            >
                <option value={BY_HAND}>{t('byHand')}</option>
                {SOURCES.map((source) => (
                    <option key={source} value={source}>
                        {t(SOURCE_LABEL_KEYS[source])}
                    </option>
                ))}
            </select>
            {value ? (
                <p id={hintId} className="text-xs text-text-muted dark:text-text-muted-dark">
                    {t('hint')}
                </p>
            ) : null}
        </div>
    );
}
