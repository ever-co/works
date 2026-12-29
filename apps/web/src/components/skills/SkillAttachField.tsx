'use client';

import { useTranslations } from 'next-intl';
import { Select } from '@/components/ui/select';
import { SkillBindingTargetPicker } from '@/components/skills/SkillBindingTargetPicker';
import type { SkillBindingTargetType } from '@/lib/api/skills';
import { cn } from '@/lib/utils';

export interface SkillAttachTarget {
    targetType: SkillBindingTargetType;
    targetId: string;
}

const TARGET_TYPES: SkillBindingTargetType[] = ['tenant', 'agent', 'work', 'mission', 'idea'];

/** The choice "this Agent", which names its target already. */
const THIS_AGENT = 'this-agent';

export function isAttachTargetComplete(target: SkillAttachTarget): boolean {
    return target.targetType === 'tenant' || target.targetId.trim() !== '';
}

/** What a Skill is attached to: a kind of target, then the one. */
export function SkillAttachField({
    id,
    label,
    value,
    onChange,
    thisAgent,
}: {
    id: string;
    label: string;
    value: SkillAttachTarget;
    onChange: (target: SkillAttachTarget) => void;
    /** The Agent of the run: offered first, by its name. */
    thisAgent?: { id: string; name: string };
}) {
    const t = useTranslations('dashboard.skillsPage.detail');
    const tCapture = useTranslations('dashboard.skillsPage.capture');
    const isThisAgent = value.targetType === 'agent' && value.targetId === thisAgent?.id;

    const choose = (choice: string) => {
        if (choice === THIS_AGENT && thisAgent) {
            onChange({ targetType: 'agent', targetId: thisAgent.id });
            return;
        }
        onChange({ targetType: choice as SkillBindingTargetType, targetId: '' });
    };

    return (
        <div>
            <label
                htmlFor={id}
                className="mb-2 block text-xs font-medium text-text dark:text-text-dark"
            >
                {label}
            </label>
            <div className={cn('grid grid-cols-1 gap-2', !isThisAgent && 'sm:grid-cols-2')}>
                <Select
                    id={id}
                    size="xs"
                    value={isThisAgent ? THIS_AGENT : value.targetType}
                    onValueChange={choose}
                    data-testid={id}
                >
                    {thisAgent ? (
                        <option value={THIS_AGENT}>
                            {tCapture('attachThisAgent', { agentName: thisAgent.name })}
                        </option>
                    ) : null}
                    {TARGET_TYPES.map((targetType) => (
                        <option key={targetType} value={targetType}>
                            {t(targetType)}
                        </option>
                    ))}
                </Select>
                {isThisAgent ? null : (
                    <div>
                        {value.targetType === 'tenant' ? null : (
                            <label htmlFor={`${id}-target`} className="sr-only">
                                {t('target')}
                            </label>
                        )}
                        <SkillBindingTargetPicker
                            id={`${id}-target`}
                            targetType={value.targetType}
                            value={value.targetId}
                            onChange={(targetId) => onChange({ ...value, targetId })}
                        />
                    </div>
                )}
            </div>
        </div>
    );
}
