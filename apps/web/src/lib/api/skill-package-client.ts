import { browserApiFetch } from '@/lib/api/browser-api';

export interface PackableSkill {
    id: string;
    title: string;
    slug: string;
}

export interface PackageSkillChoice {
    id: string;
    /** Name to use in the package. The Skill keeps its own name. */
    name?: string;
}

export type SkillPackageProblemReason =
    | 'name_refused'
    | 'name_repeated'
    | 'description_missing'
    | 'description_too_long'
    | 'tools_unusable'
    | 'file_unreadable';

export interface SkillPackageProblem {
    skillId: string;
    title: string;
    reason: SkillPackageProblemReason;
    name?: string;
    suggestion?: string;
    detail?: string;
}

export type SkillPackageRefusal =
    | { kind: 'name'; suggestion?: string }
    | { kind: 'skills'; problems: SkillPackageProblem[] }
    | { kind: 'tooLarge'; limitMb: number }
    | { kind: 'failed' };

export type SkillPackageResult =
    { ok: true; filename: string; archive: Blob } | { ok: false; refusal: SkillPackageRefusal };

interface RefusalBody {
    code?: string;
    suggestion?: string;
    problems?: SkillPackageProblem[];
    limitMb?: number;
}

export async function loadPackableSkills(): Promise<PackableSkill[]> {
    const response = await browserApiFetch('/api/skills/package');
    if (!response.ok) {
        throw new Error(`Request failed (${response.status})`);
    }
    const body = (await response.json()) as { skills: PackableSkill[] };
    return body.skills;
}

function toRefusal(body: RefusalBody): SkillPackageRefusal {
    if (body.code === 'skill_package_name_refused') {
        return { kind: 'name', suggestion: body.suggestion };
    }
    if (body.code === 'skill_package_skills_refused' && body.problems) {
        return { kind: 'skills', problems: body.problems };
    }
    if (body.code === 'skill_package_too_large') {
        return { kind: 'tooLarge', limitMb: body.limitMb ?? 50 };
    }
    return { kind: 'failed' };
}

export async function buildSkillPackage(
    name: string,
    skills: PackageSkillChoice[],
): Promise<SkillPackageResult> {
    const response = await browserApiFetch('/api/skills/package', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, skills }),
    });
    if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as RefusalBody;
        return { ok: false, refusal: toRefusal(body) };
    }
    return { ok: true, filename: `${name}.zip`, archive: await response.blob() };
}
