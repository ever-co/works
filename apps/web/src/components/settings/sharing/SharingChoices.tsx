'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import type { SharedViewSettingsDto } from '@ever-works/contracts/api';
import { Checkbox } from '@/components/ui/checkbox';

const HEADING_CLASS = 'text-sm font-semibold text-text dark:text-text-dark';
const HELP_CLASS = 'text-xs text-text-muted dark:text-text-muted-dark';

interface PublishedSectionsProps {
    settings: SharedViewSettingsDto;
    isSaving: boolean;
    onBoard: (isPublished: boolean) => void;
}

export function PublishedSections({ settings, isSaving, onBoard }: PublishedSectionsProps) {
    const t = useTranslations('dashboard.sharing.published');
    const tCommon = useTranslations('common');
    const isBoardOn = settings.sections.board;

    return (
        <section aria-labelledby="sharing-published-title" className="space-y-3">
            <h3 id="sharing-published-title" className={HEADING_CLASS}>
                {t('title')}
            </h3>
            <div className="flex flex-col items-start gap-2">
                <Checkbox
                    label={t('board')}
                    description={t('boardHelp')}
                    checked={isBoardOn}
                    disabled={isSaving}
                    onChange={(event) => onBoard(event.target.checked)}
                    data-testid="sharing-board"
                />
                <Checkbox
                    label={t('knowledge')}
                    description={`${t('knowledgeHelp')} · ${tCommon('comingSoon')}`}
                    checked={settings.sections.knowledge}
                    disabled
                    readOnly
                />
            </div>
            {!isBoardOn && (
                <p
                    role="status"
                    className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-text dark:text-text-dark"
                >
                    {t('nothing')}
                </p>
            )}
        </section>
    );
}

interface SearchEnginesProps {
    isAllowed: boolean;
    isSaving: boolean;
    onChoose: (isAllowed: boolean) => void;
}

export function SearchEngines({ isAllowed, isSaving, onChoose }: SearchEnginesProps) {
    const t = useTranslations('dashboard.sharing.search');
    const name = useId();
    const choices = [
        { value: 'blocked', isPicked: !isAllowed, allows: false },
        { value: 'allowed', isPicked: isAllowed, allows: true },
    ] as const;

    return (
        <fieldset disabled={isSaving} className="space-y-3">
            <legend className={HEADING_CLASS}>{t('title')}</legend>
            {choices.map((choice) => (
                <label
                    key={choice.value}
                    className="flex cursor-pointer items-start gap-2.5 text-sm text-text dark:text-text-dark"
                >
                    <input
                        type="radio"
                        name={name}
                        value={choice.value}
                        checked={choice.isPicked}
                        onChange={() => onChoose(choice.allows)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-primary disabled:opacity-50"
                    />
                    <span>
                        <span className="block">{t(choice.value)}</span>
                        <span className={HELP_CLASS}>{t(`${choice.value}Help`)}</span>
                    </span>
                </label>
            ))}
        </fieldset>
    );
}
