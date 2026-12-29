'use client';

import { useTranslations } from 'next-intl';
import { Sparkles, Unlink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type { SkillBindingUse, TargetSkillBinding } from '@/lib/api/skills';
import { TargetSkillTitle } from './TargetSkillTitle';

interface Props {
    row: TargetSkillBinding;
    hasGeneration: boolean;
    isBusy: boolean;
    onChangeUse: (use: Partial<SkillBindingUse>) => void;
    onDetach: () => void;
}

/** One Skill attached to the Work, with a switch for each thing it can be used for. */
export function WorkSkillRow({ row, hasGeneration, isBusy, onChangeUse, onDetach }: Props) {
    const t = useTranslations('dashboard.workSkills');
    const { skill } = row;

    return (
        <li className="flex flex-col gap-3 p-4" data-testid={`work-skill-${skill.slug}`}>
            <div className="flex items-start gap-3">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <TargetSkillTitle skill={skill} />
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={onDetach}
                    disabled={isBusy}
                    aria-label={t('detachSkill', { skill: skill.title })}
                    className="shrink-0 gap-1.5 text-danger hover:text-danger dark:text-danger"
                >
                    <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('detach')}
                </Button>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-3 ps-7">
                {hasGeneration && (
                    <UseSwitch
                        use={t('generation')}
                        skill={skill.title}
                        checked={row.injectIntoGenerator}
                        disabled={isBusy}
                        onChange={(injectIntoGenerator) => onChangeUse({ injectIntoGenerator })}
                    />
                )}
                <UseSwitch
                    use={t('agents')}
                    skill={skill.title}
                    checked={row.injectIntoAgent}
                    disabled={isBusy}
                    onChange={(injectIntoAgent) => onChangeUse({ injectIntoAgent })}
                />
            </div>
        </li>
    );
}

interface UseSwitchProps {
    use: string;
    skill: string;
    checked: boolean;
    disabled: boolean;
    onChange: (checked: boolean) => void;
}

function UseSwitch({ use, skill, checked, disabled, onChange }: UseSwitchProps) {
    const t = useTranslations('dashboard.workSkills');

    return (
        <span className="inline-flex items-center gap-2">
            <Switch
                checked={checked}
                disabled={disabled}
                onChange={onChange}
                className="mt-0"
                aria-label={t('switchName', { use, skill })}
            />
            <span className="text-sm text-text-secondary dark:text-text-secondary-dark">{use}</span>
        </span>
    );
}
