import { createHash } from 'crypto';
import * as semver from 'semver';
import type { Skill, SkillFrontmatter } from '../entities/skill.entity';

/** The parts of an installed Skill that come from the catalog, and that an update replaces. */
export interface CatalogContent {
    title: string;
    description: string;
    frontmatter: SkillFrontmatter;
    body: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Keeps the hash the same when a form or a database hands the header fields back in another order. */
function withSortedKeys(_key: string, value: unknown): unknown {
    if (!isPlainObject(value)) return value;
    const names = Object.keys(value).sort();
    return Object.fromEntries(names.map((name) => [name, value[name]]));
}

export function hashCatalogContent(content: CatalogContent): string {
    const { title, description, frontmatter, body } = content;
    const text = JSON.stringify([title, description, frontmatter, body], withSortedKeys);
    return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Whether the person changed the Skill after the catalog wrote it. `null` when that is not known:
 * the Skill was installed before the hash was kept, or did not come from a catalog.
 */
export function changedSinceInstall(skill: Skill): boolean | null {
    if (!skill.sourceContentHash) return null;
    const current = hashCatalogContent({
        title: skill.title,
        description: skill.description,
        frontmatter: skill.frontmatter,
        body: skill.instructionsMd,
    });
    return current !== skill.sourceContentHash;
}

/** A catalog that went back to an older version offers no update. Other version texts only have to differ. */
export function isNewerCatalogVersion(offered: string, installed: string): boolean {
    const isComparable = Boolean(semver.valid(offered) && semver.valid(installed));
    if (isComparable) return semver.gt(offered, installed);
    return offered !== installed;
}
