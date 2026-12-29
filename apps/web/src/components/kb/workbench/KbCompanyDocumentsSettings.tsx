'use client';

import { useId, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import {
    KB_INHERITANCE_MODES,
    KB_ORG_INHERITABLE_CLASSES,
    type KbInheritableClass,
    type KbInheritanceMode,
    type KbInheritanceSettings,
} from '@ever-works/contracts';
import { updateKbInheritanceAction } from '@/app/actions/works/kb-inheritance';
import { useKbValueLabel } from '@/components/kb/use-kb-value-label';
import { Select } from '@/components/ui/select';
import { useRouter } from '@/i18n/navigation';
import { isLostAnswer } from '@/lib/lost-answer';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';

interface KbCompanyDocumentsSettingsProps {
    readonly workId: string;
    /** `null` when they could not be loaded. */
    readonly settings: KbInheritanceSettings | null;
    readonly mayEdit: boolean;
}

/** What a Work does with the documents its organization publishes for all Works. */
export function KbCompanyDocumentsSettings({
    workId,
    settings,
    mayEdit,
}: KbCompanyDocumentsSettingsProps) {
    const t = useTranslations('dashboard.workDetail.kb.companyDocuments');
    const headingId = useId();
    const hasNoOrganization = settings?.companyDocuments === null;
    if (hasNoOrganization) return null;

    return (
        <section
            aria-labelledby={headingId}
            data-testid="kb-company-documents"
            className="mt-4 flex flex-col gap-4 rounded-lg border border-border bg-card/50 p-4 text-sm dark:border-border-dark dark:bg-card-primary-dark/30"
        >
            <header className="flex flex-col gap-1">
                <h3 id={headingId} className="font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h3>
                <p className="text-text-muted dark:text-text-muted-dark">{t('lead')}</p>
            </header>
            {settings?.companyDocuments ? (
                <CompanyDocumentsChoice
                    workId={workId}
                    initialModes={settings.modes}
                    counts={settings.companyDocuments}
                    mayEdit={mayEdit}
                />
            ) : (
                <p role="alert" className="text-text-muted dark:text-text-muted-dark">
                    {t('loadFailed')}
                </p>
            )}
        </section>
    );
}

interface CompanyDocumentsChoiceProps {
    readonly workId: string;
    readonly initialModes: KbInheritanceSettings['modes'];
    readonly counts: NonNullable<KbInheritanceSettings['companyDocuments']>;
    readonly mayEdit: boolean;
}

function CompanyDocumentsChoice({
    workId,
    initialModes,
    counts,
    mayEdit,
}: CompanyDocumentsChoiceProps) {
    const t = useTranslations('dashboard.workDetail.kb.companyDocuments');
    const router = useRouter();
    const answerOf = useAnswerOf();
    const [modes, setModes] = useState(initialModes);
    const [isSaved, setIsSaved] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [isSaving, startSaving] = useTransition();

    const choose = (documentClass: KbInheritableClass, mode: KbInheritanceMode) => {
        const previous = modes;
        setModes({ ...modes, [documentClass]: mode });
        setIsSaved(false);
        setProblem(null);
        startSaving(async () => {
            const saving = updateKbInheritanceAction({ workId, documentClass, mode });
            const result = await answerOf(saving, { canRepeat: true });
            if (isLostAnswer(result)) {
                setModes(previous);
                setProblem(result.error);
                return;
            }
            if (result.ok) {
                setModes(result.modes);
                setIsSaved(true);
                // The tree lists the company documents the Work uses.
                router.refresh();
                return;
            }
            setModes(previous);
            setProblem(t(result.problem));
        });
    };

    return (
        <>
            <div className="grid gap-4 md:grid-cols-3">
                {KB_ORG_INHERITABLE_CLASSES.map((documentClass) => (
                    <ClassChoice
                        key={documentClass}
                        documentClass={documentClass}
                        mode={modes[documentClass]}
                        count={counts[documentClass]}
                        mayEdit={mayEdit}
                        isSaving={isSaving}
                        onChoose={(mode) => choose(documentClass, mode)}
                    />
                ))}
            </div>
            {mayEdit ? null : (
                <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('readOnly')}</p>
            )}
            {problem ? (
                <p role="alert" className="text-red-700 dark:text-red-300">
                    {problem}
                </p>
            ) : null}
            <p
                role="status"
                className="text-xs text-text-muted empty:hidden dark:text-text-muted-dark"
            >
                {isSaved ? t('saved') : null}
            </p>
        </>
    );
}

/** The company's `seo` documents are listed in a Work; no prompt carries them by itself. */
function explanationKey(documentClass: KbInheritableClass, mode: KbInheritanceMode) {
    if (mode === 'disabled') return 'explain.disabled' as const;
    if (documentClass === 'seo') return `explainSeo.${mode}` as const;
    return `explain.${mode}` as const;
}

interface ClassChoiceProps {
    readonly documentClass: KbInheritableClass;
    readonly mode: KbInheritanceMode;
    readonly count: number;
    readonly mayEdit: boolean;
    readonly isSaving: boolean;
    readonly onChoose: (mode: KbInheritanceMode) => void;
}

function ClassChoice({
    documentClass,
    mode,
    count,
    mayEdit,
    isSaving,
    onChoose,
}: ClassChoiceProps) {
    const t = useTranslations('dashboard.workDetail.kb.companyDocuments');
    const valueLabel = useKbValueLabel();
    const fieldId = useId();
    const classLabel = valueLabel('type', documentClass);

    return (
        <div data-testid={`kb-company-documents-${documentClass}`} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="font-medium text-text dark:text-text-dark">
                    {mayEdit ? <label htmlFor={fieldId}>{classLabel}</label> : classLabel}
                </span>
                <span className="text-xs text-text-muted dark:text-text-muted-dark">
                    {t('count', { count })}
                </span>
            </div>
            {mayEdit ? (
                <Select
                    id={fieldId}
                    aria-label={classLabel}
                    value={mode}
                    disabled={isSaving}
                    onValueChange={(next) => onChoose(next as KbInheritanceMode)}
                >
                    {KB_INHERITANCE_MODES.map((option) => (
                        <option key={option} value={option}>
                            {t(`modes.${option}`)}
                        </option>
                    ))}
                </Select>
            ) : (
                <p className="text-text dark:text-text-dark">{t(`modes.${mode}`)}</p>
            )}
            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                {t(explanationKey(documentClass, mode))}
            </p>
        </div>
    );
}
