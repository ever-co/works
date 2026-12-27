'use client';

import { useTranslations } from 'next-intl';
import type { ReadinessDto, ResolvedLadderEntry, TrustRung } from '@ever-works/contracts';
import { RungDialog } from './RungDialog';
import { useSafetyNames } from './use-safety-names';

/** One rung up: what it is now, what it becomes, and what the last weeks say about it. */
export function PromoteDialog({
    entry,
    rung,
    readiness,
    saving,
    onConfirm,
    onCancel,
}: {
    entry: ResolvedLadderEntry;
    rung: TrustRung;
    /** The record of this kind of work, or null when it could not be read. */
    readiness: ReadinessDto | null;
    saving: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}) {
    const t = useTranslations('dashboard.settings.safety.promote');
    const names = useSafetyNames();
    const name = names.category(entry.category);
    const nameToType = rung === 'auto' ? name : null;

    return (
        <RungDialog
            title={t('title', { category: name })}
            confirmLabel={t('confirm', { rung: names.rung(rung) })}
            nameToType={nameToType}
            saving={saving}
            onConfirm={onConfirm}
            onCancel={onCancel}
        >
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2">
                <RungLine label={t('now')} rung={entry.rung} />
                <RungLine label={t('next')} rung={rung} />
            </dl>
            <PromotionRecord readiness={readiness} />
            <p className="text-text-muted dark:text-text-muted-dark">{t('nothingGraduates')}</p>
        </RungDialog>
    );
}

function RungLine({ label, rung }: { label: string; rung: TrustRung }) {
    const names = useSafetyNames();
    return (
        <>
            <dt className="text-text-muted dark:text-text-muted-dark">{label}</dt>
            <dd>
                <span className="font-medium">{names.rung(rung)}</span>
                <span className="block text-text-muted dark:text-text-muted-dark">
                    {names.rungHelp(rung)}
                </span>
            </dd>
        </>
    );
}

function PromotionRecord({ readiness }: { readiness: ReadinessDto | null }) {
    const t = useTranslations('dashboard.settings.safety.promote');
    if (!readiness) {
        return <p className="text-text-muted dark:text-text-muted-dark">{t('recordMissing')}</p>;
    }
    return (
        <div className="space-y-1 rounded-md border border-border p-3 dark:border-border-dark">
            <p className="font-medium">{t('record', { days: readiness.windowDays })}</p>
            <p>
                {t('recordCounts', {
                    answered: readiness.answered,
                    approved: readiness.approved,
                    rejected: readiness.rejected,
                    withdrawn: readiness.withdrawn,
                })}
            </p>
            <p>{t('recordOther', { count: readiness.otherRefusals })}</p>
            <p className="font-medium">{readiness.ready ? t('looksReady') : t('notReady')}</p>
        </div>
    );
}
