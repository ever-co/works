import 'server-only';
import { skillsAPI, type Skill, type TargetSkill, type TargetSkillBinding } from './skills';

/** Everything the Skills tab of a Work shows. */
export interface WorkSkills {
    attached: TargetSkillBinding[];
    /** Attached to the whole account: they reach this Work and are changed elsewhere. */
    inherited: TargetSkillBinding[];
    /** What the person can attach. */
    library: TargetSkill[];
}

const LIBRARY_PAGE_SIZE = 200;

function librarySkill(skill: Skill): TargetSkill {
    return {
        id: skill.id,
        slug: skill.slug,
        title: skill.title,
        description: skill.description,
        version: skill.version,
        cardState: skill.cardState ?? 'unknown',
    };
}

async function loadLibrary(): Promise<TargetSkill[]> {
    const found: Skill[] = [];
    let total = 0;
    do {
        const page = await skillsAPI.listInstalled({
            limit: LIBRARY_PAGE_SIZE,
            offset: found.length,
        });
        const rows = page.data ?? [];
        if (rows.length === 0) break;
        found.push(...rows);
        total = page.meta?.total ?? 0;
    } while (found.length < total);
    return found.map(librarySkill);
}

export async function loadWorkSkills(workId: string): Promise<WorkSkills> {
    const [bindings, library] = await Promise.all([
        skillsAPI.listTargetBindings('work', workId),
        loadLibrary(),
    ]);
    return { attached: bindings.data, inherited: bindings.inherited, library };
}
