import { Injectable, Logger } from '@nestjs/common';
import { SkillsFacadeService, type SkillCatalogVersion } from '@ever-works/agent/facades';
import { isNewerCatalogVersion, type Skill } from '@ever-works/agent/skills';
import type { SkillCatalogEntry } from '@ever-works/plugin';

/**
 * A catalog can be read over the network. A page of Skills doesn't wait longer than this for it:
 * the read goes on, and the next load of the page has the answer.
 */
const CATALOG_WAIT_MS = 1500;

/** Not every provider keeps what it read, so a person who opens several Skills reads it once. */
const CATALOG_MEMORY_MS = 5 * 60_000;
const MAX_REMEMBERED_CATALOGS = 200;

/** Skill id → the newer version its catalog has now. A Skill that is up to date is not in it. */
export type NewerVersions = ReadonlyMap<string, string>;

type CatalogVersions = ReadonlyMap<string, SkillCatalogVersion>;

const NONE: NewerVersions = new Map();

function isNewerForSkill(skill: Skill, offered: SkillCatalogVersion): boolean {
    // Another catalog can use the same slug for a different Skill.
    const isOtherCatalog = Boolean(skill.sourcePath) && skill.sourcePath !== offered.providerId;
    if (isOtherCatalog) return false;
    const installed = skill.sourceCatalogVersion ?? skill.version;
    return isNewerCatalogVersion(offered.version, installed);
}

/** Which installed Skills have a newer version in the catalog they came from. */
@Injectable()
export class SkillCatalogUpdatesService {
    private readonly logger = new Logger(SkillCatalogUpdatesService.name);
    /** Per person, because the enabled providers and their settings are. The oldest comes first. */
    private readonly catalogs = new Map<
        string,
        { readAt: number; versions: Promise<CatalogVersions> }
    >();

    constructor(private readonly facade: SkillsFacadeService) {}

    /** Never fails and never waits long: a page shows its Skills without this answer too. */
    async findNewerVersions(userId: string, skills: readonly Skill[]): Promise<NewerVersions> {
        const hasCatalogSkill = skills.some((skill) => Boolean(skill.sourceCatalogSlug));
        if (!hasCatalogSkill) return NONE;

        let timer: ReturnType<typeof setTimeout> | undefined;
        const limit = new Promise<NewerVersions>((resolve) => {
            timer = setTimeout(() => resolve(NONE), CATALOG_WAIT_MS);
        });
        const answer = this.compareWithCatalog(userId, skills).catch((err: unknown) => {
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
        const { entry, providerId } = found;
        if (!isNewerForSkill(skill, { version: entry.version, providerId })) return null;
        return entry;
    }

    private async compareWithCatalog(
        userId: string,
        skills: readonly Skill[],
    ): Promise<NewerVersions> {
        const versions = await this.catalogOf(userId);
        const newer = new Map<string, string>();
        for (const skill of skills) {
            if (!skill.sourceCatalogSlug) continue;
            const offered = versions.get(skill.sourceCatalogSlug);
            if (!offered) continue;
            if (isNewerForSkill(skill, offered)) newer.set(skill.id, offered.version);
        }
        return newer;
    }

    private catalogOf(userId: string): Promise<CatalogVersions> {
        const known = this.catalogs.get(userId);
        const isFresh = known !== undefined && Date.now() - known.readAt < CATALOG_MEMORY_MS;
        if (isFresh) return known.versions;

        const versions = this.facade.listVersions({ userId });
        this.remember(userId, versions);
        return versions;
    }

    private remember(userId: string, versions: Promise<CatalogVersions>): void {
        this.catalogs.delete(userId);
        const [oldest] = this.catalogs.keys();
        if (oldest !== undefined && this.catalogs.size >= MAX_REMEMBERED_CATALOGS) {
            this.catalogs.delete(oldest);
        }
        this.catalogs.set(userId, { readAt: Date.now(), versions });
        versions.catch(() => {
            const isStillThisRead = this.catalogs.get(userId)?.versions === versions;
            if (isStillThisRead) this.catalogs.delete(userId);
        });
    }
}
