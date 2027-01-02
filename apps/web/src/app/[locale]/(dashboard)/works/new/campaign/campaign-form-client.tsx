'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Megaphone } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { PageHeader } from '@/components/common/PageHeader';
import { useRouter } from '@/i18n/navigation';
import { createCampaignWork } from '@/app/actions/dashboard/works';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { useNumberDraft } from '@/lib/hooks/use-number-draft';
import type { TypedNumber } from '@/lib/utils/typed-number';

const TARGET_FIELD = 'campaign-target';
const TARGET_PROBLEM = 'campaign-target-problem';

/** Split a comma-separated channel list into trimmed, deduped entries. */
export function parseChannels(raw: string): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const part of raw.split(',')) {
        const trimmed = part.trim().slice(0, 40);
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(trimmed);
        if (out.length >= 10) break;
    }
    return out;
}

/** The field takes whole numbers from 1 up, so an unclear `1.234` can only be the thousand. */
function wholeTarget(typed: TypedNumber): number | null {
    let value = 0;
    if (typed.kind === 'number') value = typed.value;
    if (typed.kind === 'unclear') value = typed.choices[0];
    const isAllowed = Number.isInteger(value) && value >= 1;
    if (!isAllowed) return null;
    return value;
}

function campaignTarget(value: number | null, unit: string) {
    if (value === null) return undefined;
    const label = unit.trim();
    if (!label) return { value };
    return { value, unit: label };
}

/**
 * Campaign brief form — name + objective (+ optional target and channels).
 *
 * Submits to the single activation endpoint, which provisions the Work,
 * the Goal, the go-to-market Agents, the seeded pipeline Tasks and the
 * pipeline preference in one owner-scoped, all-or-nothing call.
 */
export default function CampaignFormClient() {
    const t = useTranslations('dashboard.workCreation.campaign');
    const router = useRouter();
    const answerOf = useAnswerOf();

    const [name, setName] = useState('');
    const [objective, setObjective] = useState('');
    const [refusedTarget, setRefusedTarget] = useState<string | null>(null);
    const [targetUnit, setTargetUnit] = useState('');
    const target = useNumberDraft({ unit: targetUnit, min: 1 });
    const [channels, setChannels] = useState('');
    const [pending, startTransition] = useTransition();

    const canSubmit = name.trim().length > 0 && objective.trim().length > 0 && !pending;

    const isTargetRefused = refusedTarget === target.draft;

    const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!canSubmit) return;

        const typedTarget = target.readDraft();
        const targetValue = wholeTarget(typedTarget);
        const isRefused = typedTarget.kind !== 'empty' && targetValue === null;
        if (isRefused) {
            setRefusedTarget(target.draft);
            const field = event.currentTarget.elements.namedItem(TARGET_FIELD);
            if (field instanceof HTMLElement) field.focus();
            return;
        }

        startTransition(async () => {
            const result = await answerOf(
                createCampaignWork({
                    name: name.trim(),
                    objective: objective.trim(),
                    target: campaignTarget(targetValue, targetUnit),
                    channels: parseChannels(channels),
                }),
            );

            if (!result.success) {
                toast.error(result.error || t('failed'));
                return;
            }

            toast.success(t('success', { name: result.campaign.work.name }));
            if (!result.campaign.pipeline.applied) {
                toast.warning(t('pipelineNotPinned'));
            }
            router.push(`/works/${result.campaign.work.id}`);
        });
    };

    return (
        <div className="w-full space-y-6">
            <PageHeader icon={Megaphone} title={t('title')} subtitle={t('subtitle')} tone="work" />

            <form
                onSubmit={handleSubmit}
                className={cn(
                    'rounded-lg border overflow-hidden',
                    'bg-card dark:bg-card-primary-dark/30',
                    'border-card-border dark:border-border-secondary-dark',
                )}
                data-testid="campaign-brief-form"
            >
                <div className="px-5 py-4 space-y-4">
                    <div className="space-y-1.5">
                        <label
                            htmlFor="campaign-name"
                            className="text-xs font-medium text-text dark:text-text-dark"
                        >
                            {t('nameLabel')}
                        </label>
                        <Input
                            id="campaign-name"
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            placeholder={t('namePlaceholder')}
                            maxLength={100}
                            disabled={pending}
                            required
                        />
                    </div>

                    <div className="space-y-1.5">
                        <label
                            htmlFor="campaign-objective"
                            className="text-xs font-medium text-text dark:text-text-dark"
                        >
                            {t('objectiveLabel')}
                        </label>
                        <Textarea
                            id="campaign-objective"
                            value={objective}
                            onChange={(event) => setObjective(event.target.value)}
                            placeholder={t('objectivePlaceholder')}
                            maxLength={500}
                            rows={3}
                            disabled={pending}
                            required
                        />
                    </div>

                    <div className="space-y-1.5">
                        <span className="text-xs font-medium text-text dark:text-text-dark">
                            {t('targetLabel')}
                        </span>
                        <div className="flex items-center gap-2">
                            <Input
                                aria-label={t('targetLabel')}
                                {...target.field}
                                id={TARGET_FIELD}
                                onStep={target.step}
                                aria-invalid={isTargetRefused}
                                aria-describedby={isTargetRefused ? TARGET_PROBLEM : undefined}
                                className="rtl:pr-4 rtl:pl-8 rtl:text-right"
                                placeholder={t('targetValuePlaceholder')}
                                disabled={pending}
                            />
                            <Input
                                aria-label={t('targetUnitPlaceholder')}
                                value={targetUnit}
                                onChange={(event) => setTargetUnit(event.target.value)}
                                placeholder={t('targetUnitPlaceholder')}
                                maxLength={32}
                                disabled={pending}
                            />
                        </div>
                        {isTargetRefused && (
                            <p id={TARGET_PROBLEM} role="alert" className="text-xs text-danger">
                                {t('targetInvalid')}
                            </p>
                        )}
                    </div>

                    <div className="space-y-1.5">
                        <label
                            htmlFor="campaign-channels"
                            className="text-xs font-medium text-text dark:text-text-dark"
                        >
                            {t('channelsLabel')}
                        </label>
                        <Input
                            id="campaign-channels"
                            value={channels}
                            onChange={(event) => setChannels(event.target.value)}
                            placeholder={t('channelsPlaceholder')}
                            disabled={pending}
                        />
                        <p className="text-xs text-text-muted dark:text-text-muted-dark">
                            {t('channelsHelper')}
                        </p>
                    </div>

                    <div className="rounded-md border border-border dark:border-border-dark px-4 py-3">
                        <h3 className="text-xs font-semibold text-text dark:text-text-dark">
                            {t('provisions.title')}
                        </h3>
                        <ul className="mt-1.5 space-y-1 text-xs text-text-muted dark:text-text-muted-dark list-disc ps-4">
                            <li>{t('provisions.work')}</li>
                            <li>{t('provisions.goal')}</li>
                            <li>{t('provisions.agents')}</li>
                            <li>{t('provisions.tasks')}</li>
                            <li>{t('provisions.pipeline')}</li>
                        </ul>
                    </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-card-border dark:border-border-secondary-dark px-5 py-3.5">
                    <Button type="submit" disabled={!canSubmit} data-testid="campaign-submit">
                        {pending && <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" />}
                        {pending ? t('submitting') : t('submit')}
                    </Button>
                </div>
            </form>
        </div>
    );
}
