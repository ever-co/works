'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { SearchableSelect } from '@/components/ui/searchable-select';
import type { TargetSkill, TargetSkillBinding } from '@/lib/api/skills';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';

interface Props {
    library: TargetSkill[];
    attached: TargetSkillBinding[];
    isBusy: boolean;
    /** Answers whether the Skill was attached, so a failed choice stays selected. */
    onAttach: (skill: TargetSkill) => Promise<boolean>;
    className?: string;
}

function nothingToAttachKey(library: TargetSkill[]) {
    if (library.length === 0) return 'libraryEmpty';
    return 'allAttached';
}

function attachButtonKey(isBusy: boolean) {
    if (isBusy) return 'attaching';
    return 'attach';
}

export function AttachSkillPanel({ library, attached, isBusy, onAttach, className }: Props) {
    const t = useTranslations('dashboard.workSkills');
    const [chosenId, setChosenId] = useState('');

    const attachedIds = new Set(attached.map((row) => row.skillId));
    const available = library.filter((skill) => !attachedIds.has(skill.id));
    const chosen = available.find((skill) => skill.id === chosenId);

    const attachChosen = async () => {
        if (!chosen) return;
        const isAttached = await onAttach(chosen);
        if (isAttached) setChosenId('');
    };

    if (available.length === 0) {
        return (
            <section
                className={cn(
                    'flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between',
                    className,
                )}
            >
                <p className="text-sm text-text-muted dark:text-text-muted-dark">
                    {t(nothingToAttachKey(library))}
                </p>
                <Button variant="secondary" size="sm" href={ROUTES.DASHBOARD_AGENTS_SKILLS}>
                    {t('openLibrary')}
                </Button>
            </section>
        );
    }

    return (
        <section
            className={cn('flex flex-col gap-3 p-4 sm:flex-row sm:items-end', className)}
            aria-label={t('attachLabel')}
        >
            <div className="min-w-0 flex-1">
                <SearchableSelect
                    label={t('attachLabel')}
                    value={chosenId}
                    onChange={setChosenId}
                    options={available.map((skill) => ({
                        value: skill.id,
                        label: skill.title,
                        description: skill.description,
                    }))}
                    placeholder={t('attachPlaceholder')}
                    disabled={isBusy}
                    testId="work-skills-attach"
                />
            </div>
            <Button onClick={attachChosen} loading={isBusy} disabled={isBusy || !chosen}>
                {t(attachButtonKey(isBusy))}
            </Button>
        </section>
    );
}
