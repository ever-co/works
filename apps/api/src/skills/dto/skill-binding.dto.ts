import type { SkillCardState } from '@ever-works/contracts';
import type { SkillBinding } from '@ever-works/agent/skills';

/** One Skill attached to a target, with the few facts of the Skill a list shows. */
export type TargetSkillBindingDto = Pick<
    SkillBinding,
    'id' | 'skillId' | 'targetType' | 'priority' | 'injectIntoAgent' | 'injectIntoGenerator'
> & {
    targetId: string | null;
    skill: {
        id: string;
        slug: string;
        title: string;
        description: string;
        version: string;
        cardState: SkillCardState;
    };
};

/** `GET /api/skill-bindings`. */
export interface TargetSkillBindingsDto {
    /** Attached to the target itself. */
    data: TargetSkillBindingDto[];
    /** Attached to the whole account, so they reach the target too. */
    inherited: TargetSkillBindingDto[];
}
