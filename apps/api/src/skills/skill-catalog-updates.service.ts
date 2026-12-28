import { Injectable, Logger } from '@nestjs/common';
import { SkillsFacadeService } from '@ever-works/agent/facades';
import { isNewerCatalogVersion, type Skill } from '@ever-works/agent/skills';
import type { SkillCatalogEntry } from '@ever-works/plugin';

/**
 * A catalog is read over the network about once an hour. A page of Skills doesn't wait longer than
 * this for it: the read goes on, and the next load of the page has the answer.
 */
const CATALOG_WAIT_MS = 1500;

/** Skill id → the newer version its catalog has now. A Skill that is up to date is not in it. */
export type NewerVersions = ReadonlyMap<string, string>;

const NONE: NewerVersions = new Map();

function installedVersionOf(skill: Skill): string {
    return skill.sourceCatalogVersion ?? skill.version;
}

/** The oldest installed version per catalog entry: one entry can be installed at several owners. */
function oldestVersions(skills: readonly Skill[]): Record<string, string> {
    const oldest: Record<string, string> = {};
    for (const skill of skills) {
        const slug = skill.sourceCatalogSlug;
        if (!slug) continue;
        const version = installedVersionOf(skill);
        const known = oldest[slug];
        if (known === undefined || isNewerCatalogVersion(known, version)) oldest[slug] = version;
    }
    return oldest;
}

/** Which installed Skills have a newer version in the catalog they came from. */
@Injectable()
export class SkillCatalogUpdatesService {
    private readonly logger = new Logger(SkillCatalogUpdatesService.name);

    constructor(private readonly facade: SkillsFacadeService) {}

    /** Never fails and never waits long: a page shows its Skills without this answer too. */
    async findNewerVersions(userId: string, skills: readonly Skill[]): Promise<NewerVersions> {
        const installed = oldestVersions(skills);
        if (Object.keys(installed).length === 0) return NONE;

        let timer: ReturnType<typeof setTimeout> | undefined;
        const limit = new Promise<NewerVersions>((resolve) => {
            timer = setTimeout(() => resolve(NONE), CATALOG_WAIT_MS);
        });
        const answer = this.compareWithCatalog(userId, skills, installed).catch((err: unknown) => {
            this.logger.warn(
                `Skill update check failed: ${err instanceof Error ? err.message : err}`,
            );
            return NONE;
        });
        try {
            return await Promise.race([answer, limit]);
        } finally {
            clearTimeout(timer);
        }
    }

    /** The entry to update a Skill to, or null when the catalog it came from has nothing newer. */
    async findNewerEntry(userId: string, skill: Skill): Promise<SkillCatalogEntry | null> {
        if (!skill.sourceCatalogSlug) return null;
        const found = await this.facade.getEntry(skill.sourceCatalogSlug, { userId });
        if (!found) return null;
        // Another catalog can use the same slug for a different Skill.
        const isOtherCatalog = Boolean(skill.sourcePath) && skill.sourcePath !== found.providerId;
        if (isOtherCatalog) return null;
        if (!isNewerCatalogVersion(found.entry.version, installedVersionOf(skill))) return null;
        return found.entry;
    }

    private async compareWithCatalog(
        userId: string,
        skills: readonly Skill[],
        installed: Record<string, string>,
    ): Promise<NewerVersions> {
        const { updated } = await this.facade.checkForUpdates(installed, { userId });
        const updatedSlugs = new Set(updated.map((update) => update.slug));
        const newer = new Map<string, string>();
        for (const skill of skills) {
            if (!skill.sourceCatalogSlug || !updatedSlugs.has(skill.sourceCatalogSlug)) continue;
            const entry = await this.findNewerEntry(userId, skill);
            if (entry) newer.set(skill.id, entry.version);
        }
        return newer;
    }
}
