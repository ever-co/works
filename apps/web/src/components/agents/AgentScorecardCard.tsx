'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Pencil, Plus, Save, Target, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import { updateAgentAction } from '@/app/actions/agents';
import type {
    Agent,
    AgentScorecardMetric,
    AgentScorecardPeriod,
    AgentScorecardSource,
} from '@/lib/api/agents';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { numberText } from '@/lib/utils/typed-number';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { ScorecardNumberField } from './ScorecardNumberField';
import { ScorecardSourceField } from './ScorecardSourceField';

/**
 * Agent Scorecards — display + editing of the quantified per-Agent goals
 * stored on `agents.scorecard`. The API counts the metrics that say
 * `countedFrom`; a person types the others.
 *
 * Follow-up (NOT built): the org-dashboard at-risk roll-up.
 */

type ScorecardStatus = 'exceeded' | 'on_track' | 'behind' | 'critical';

const PERIODS: AgentScorecardPeriod[] = ['weekly', 'monthly', 'quarterly'];

// Client-side mirror of `scorecardStatus` in
// `packages/agent/src/agents/scorecard.ts` — apps/web keeps no runtime
// dep on the agent package (see the note atop `lib/api/agents.ts`).
function scorecardStatus(metric: AgentScorecardMetric): ScorecardStatus | null {
    const { current } = metric;
    if (current === null) return null;
    if (metric.floor != null && current < metric.floor) return 'critical';
    if (metric.stretch != null && current >= metric.stretch) return 'exceeded';
    if (current >= metric.target) return 'on_track';
    return 'behind';
}

const neutralBadgeClasses =
    'border-border/60 text-text-secondary dark:border-border-dark/60 dark:text-text-secondary-dark';

const statusBadgeClasses: Record<ScorecardStatus, string> = {
    exceeded:
        'border-green-500/30 bg-green-500/10 text-green-600 dark:border-green-400/30 dark:bg-green-400/10 dark:text-green-400',
    on_track: neutralBadgeClasses,
    behind: 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-400',
    critical:
        'border-red-500/30 bg-red-500/10 text-red-600 dark:border-red-400/30 dark:bg-red-400/10 dark:text-red-400',
};

const statusBarClasses: Record<ScorecardStatus, string> = {
    exceeded: 'bg-green-500',
    on_track: 'bg-primary',
    behind: 'bg-amber-500',
    critical: 'bg-red-500',
};

const statusLabelKeys: Record<ScorecardStatus, 'exceeded' | 'onTrack' | 'behind' | 'critical'> = {
    exceeded: 'exceeded',
    on_track: 'onTrack',
    behind: 'behind',
    critical: 'critical',
};

function progressPercent(metric: AgentScorecardMetric): number {
    const { current } = metric;
    if (current === null) return 0;
    if (metric.target > 0) {
        return Math.max(0, Math.min(100, (current / metric.target) * 100));
    }
    // Zero/negative targets: only show a full bar once current strictly
    // clears the target — target=0 & current=0 reads as "not started".
    return current > metric.target ? 100 : 0;
}

interface DraftMetric {
    /** Existing kebab key; null for freshly-added rows (derived from label on save). */
    key: string | null;
    label: string;
    target: FieldNumber;
    current: FieldNumber;
    floor: FieldNumber;
    stretch: FieldNumber;
    /** Preserved from the stored metric (no unit editor in this increment). */
    unit: string | null;
    period: AgentScorecardPeriod;
    /** Null = by hand. */
    countedFrom: AgentScorecardSource | null;
}

function toDraft(metric: AgentScorecardMetric): DraftMetric {
    return {
        key: metric.key,
        label: metric.label,
        target: metric.target,
        current: metric.current,
        floor: metric.floor ?? null,
        stretch: metric.stretch ?? null,
        unit: metric.unit ?? null,
        period: metric.period,
        countedFrom: metric.countedFrom ?? null,
    };
}

function emptyDraft(): DraftMetric {
    return {
        key: null,
        label: '',
        target: null,
        current: 0,
        floor: null,
        stretch: null,
        unit: null,
        period: 'weekly',
        countedFrom: null,
    };
}

/** What to save as `current`: a counted metric has no number of its own. */
function currentToSave(draft: DraftMetric): FieldNumber {
    if (draft.countedFrom) return null;
    return draft.current;
}

function kebabify(label: string): string {
    return (
        label
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'metric'
    );
}

/** Convert drafts back into metrics; returns an error string when a row is unusable. */
function draftsToMetrics(
    drafts: DraftMetric[],
): { metrics: AgentScorecardMetric[] } | { error: 'label' | 'number' } {
    const metrics: AgentScorecardMetric[] = [];
    const usedKeys = new Set<string>();
    for (const draft of drafts) {
        const label = draft.label.trim();
        if (!label) return { error: 'label' };
        const { target, floor, stretch, countedFrom } = draft;
        const current = currentToSave(draft);
        if (typeof target !== 'number') return { error: 'number' };
        if (current instanceof UnreadableNumber) return { error: 'number' };
        if (current === null && !countedFrom) return { error: 'number' };
        if (floor instanceof UnreadableNumber) return { error: 'number' };
        if (stretch instanceof UnreadableNumber) return { error: 'number' };
        // Keep the stored key stable for existing rows; derive (and
        // de-duplicate) a kebab key for new ones.
        let key = draft.key ?? kebabify(label);
        if (usedKeys.has(key)) {
            let n = 2;
            while (usedKeys.has(`${key}-${n}`)) n += 1;
            key = `${key}-${n}`;
        }
        usedKeys.add(key);
        metrics.push({
            key,
            label,
            target,
            current,
            floor,
            stretch,
            unit: draft.unit,
            period: draft.period,
            ...(countedFrom ? { countedFrom } : {}),
        });
    }
    return { metrics };
}

const editInputClasses =
    'w-full rounded-lg border border-border/60 bg-transparent px-2.5 py-1.5 text-sm text-text ' +
    'focus:outline-none focus:ring-1 focus:ring-primary dark:border-border-dark/60 dark:text-text-dark';

interface AgentScorecardCardProps {
    agent: Agent;
}

export function AgentScorecardCard({ agent }: AgentScorecardCardProps) {
    const t = useTranslations('dashboard.agentsPage.scorecard');
    const tEditor = useTranslations('dashboard.agentsPage.scorecardEditor');
    const tCount = useTranslations('dashboard.agentsPage.scorecardCount');
    const removeLabel = (label: string): string => {
        if (!label) return tEditor('removeUnnamedMetric');
        return tEditor('removeMetric', { label });
    };
    const router = useRouter();
    const locale = useLocale();
    const [metrics, setMetrics] = useState<AgentScorecardMetric[]>(agent.scorecard ?? []);
    const [drafts, setDrafts] = useState<DraftMetric[]>([]);
    const [isEditing, setIsEditing] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const startEditing = () => {
        setDrafts(metrics.map(toDraft));
        setIsEditing(true);
    };

    const updateDraft = (index: number, patch: Partial<DraftMetric>) => {
        setDrafts((current) =>
            current.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)),
        );
    };

    const save = async () => {
        const result = draftsToMetrics(drafts);
        if ('error' in result) {
            toast.error(
                result.error === 'label' ? t('errors.labelRequired') : t('errors.numbersRequired'),
            );
            return;
        }
        setIsSubmitting(true);
        try {
            const updated = await updateAgentAction(agent.id, {
                scorecard: result.metrics.length > 0 ? result.metrics : null,
            });
            setMetrics(updated.scorecard ?? []);
            setIsEditing(false);
            toast.success(t('saved'));
            router.refresh();
        } catch (error) {
            toast.error(readableErrorMessage(error, t('errors.saveFailed')));
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <section
            data-testid="agent-scorecard"
            className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5 space-y-4"
        >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3">
                    <div className="shrink-0 w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center">
                        <Target className="w-4 h-4 text-primary" />
                    </div>
                    <div>
                        <h2 className="text-sm font-medium text-text dark:text-text-dark">
                            {t('title')}
                        </h2>
                        {!isEditing && metrics.length === 0 ? (
                            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                {t('empty')}
                            </p>
                        ) : null}
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {isEditing ? (
                        <>
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setIsEditing(false)}
                                disabled={isSubmitting}
                                className="gap-1.5 px-2.5 py-1 text-xs"
                            >
                                {t('cancel')}
                            </Button>
                            <Button
                                data-testid="scorecard-save"
                                size="sm"
                                onClick={save}
                                loading={isSubmitting}
                                className="gap-1.5 px-2.5 py-1 text-xs"
                            >
                                <Save className="h-3.5 w-3.5" />
                                {t('save')}
                            </Button>
                        </>
                    ) : (
                        <Button
                            data-testid="scorecard-edit"
                            variant="secondary"
                            size="sm"
                            onClick={startEditing}
                            className="gap-1.5 px-2.5 py-1 text-xs"
                        >
                            <Pencil className="h-3.5 w-3.5" />
                            {t('edit')}
                        </Button>
                    )}
                </div>
            </div>

            {isEditing ? (
                <div className="space-y-3">
                    {drafts.map((draft, index) => (
                        <div
                            key={draft.key ?? `new-${index}`}
                            className="rounded-lg border border-border/50 dark:border-border-dark/50 p-3 space-y-3"
                        >
                            <div className="flex flex-wrap items-end gap-3">
                                <div className="min-w-40 flex-1">
                                    <label className="block text-xs font-medium text-text dark:text-text-dark mb-1.5">
                                        {t('fields.label')}
                                    </label>
                                    <input
                                        type="text"
                                        maxLength={80}
                                        className={editInputClasses}
                                        value={draft.label}
                                        onChange={(event) =>
                                            updateDraft(index, { label: event.target.value })
                                        }
                                    />
                                </div>
                                <div className="w-36">
                                    <label className="block text-xs font-medium text-text dark:text-text-dark mb-1.5">
                                        {t('fields.period')}
                                    </label>
                                    <select
                                        className={editInputClasses}
                                        value={draft.period}
                                        onChange={(event) =>
                                            updateDraft(index, {
                                                period: event.target.value as AgentScorecardPeriod,
                                            })
                                        }
                                    >
                                        {PERIODS.map((period) => (
                                            <option key={period} value={period}>
                                                {t(`periods.${period}`)}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() =>
                                        setDrafts((current) =>
                                            current.filter((_, i) => i !== index),
                                        )
                                    }
                                    className="px-2 py-1.5"
                                    aria-label={removeLabel(draft.label)}
                                >
                                    <X className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                            <ScorecardSourceField
                                value={draft.countedFrom}
                                className={editInputClasses}
                                onChange={(countedFrom) => updateDraft(index, { countedFrom })}
                            />
                            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                                <ScorecardNumberField
                                    label={t('fields.target')}
                                    value={draft.target}
                                    className={editInputClasses}
                                    onChange={(target) => updateDraft(index, { target })}
                                />
                                {draft.countedFrom ? (
                                    <div className="space-y-1.5">
                                        <span className="block text-xs font-medium text-text dark:text-text-dark">
                                            {t('fields.current')}
                                        </span>
                                        <p className="py-1.5 text-sm text-text-muted dark:text-text-muted-dark">
                                            {tCount('counted')}
                                        </p>
                                    </div>
                                ) : (
                                    <ScorecardNumberField
                                        label={t('fields.current')}
                                        value={draft.current}
                                        className={editInputClasses}
                                        onChange={(current) => updateDraft(index, { current })}
                                    />
                                )}
                                <ScorecardNumberField
                                    label={t('fields.floor')}
                                    value={draft.floor}
                                    className={editInputClasses}
                                    onChange={(floor) => updateDraft(index, { floor })}
                                />
                                <ScorecardNumberField
                                    label={t('fields.stretch')}
                                    value={draft.stretch}
                                    className={editInputClasses}
                                    onChange={(stretch) => updateDraft(index, { stretch })}
                                />
                            </div>
                        </div>
                    ))}
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setDrafts((current) => [...current, emptyDraft()])}
                        disabled={drafts.length >= 12}
                        className="gap-1.5 px-2.5 py-1 text-xs"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        {t('addMetric')}
                    </Button>
                </div>
            ) : metrics.length > 0 ? (
                <ul className="space-y-3">
                    {metrics.map((metric) => {
                        const status = scorecardStatus(metric);
                        const badgeClasses = status
                            ? statusBadgeClasses[status]
                            : neutralBadgeClasses;
                        const barClasses = status ? statusBarClasses[status] : '';
                        const badgeText = status
                            ? t(`statuses.${statusLabelKeys[status]}`)
                            : tCount('unavailable');
                        const currentText =
                            metric.current === null ? '–' : numberText(metric.current, locale);
                        return (
                            <li
                                key={metric.key}
                                data-testid={`scorecard-metric-${metric.key}`}
                                className="rounded-lg border border-border/50 dark:border-border-dark/50 px-3 py-2.5 space-y-2"
                            >
                                <div className="flex items-center justify-between gap-3">
                                    <span
                                        dir="auto"
                                        className="text-sm text-text dark:text-text-dark truncate"
                                    >
                                        {metric.label}
                                    </span>
                                    <span
                                        className={`shrink-0 rounded-full border px-2 py-0.5 text-xs ${badgeClasses}`}
                                    >
                                        {badgeText}
                                    </span>
                                </div>
                                <div className="h-1.5 rounded-full bg-border/40 dark:bg-border-dark/40 overflow-hidden">
                                    <div
                                        className={`h-full rounded-full ${barClasses}`}
                                        style={{ width: `${progressPercent(metric)}%` }}
                                    />
                                </div>
                                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                    <bdi dir="ltr">
                                        {currentText} / {numberText(metric.target, locale)}
                                    </bdi>
                                    {metric.unit ? ` ${metric.unit}` : ''}
                                    {' · '}
                                    {t(`periods.${metric.period}`)}
                                    {metric.countedFrom ? ` · ${tCount('counted')}` : ''}
                                </p>
                                {status ? null : (
                                    <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                        {tCount('unavailableHint')}
                                    </p>
                                )}
                            </li>
                        );
                    })}
                </ul>
            ) : null}
        </section>
    );
}
