import { BadRequestException } from '@nestjs/common';
import {
    EVER_WORKS_EXTENSION_NAMESPACE,
    SKILL_DESCRIPTION_MAX_LENGTH,
} from '@ever-works/agent-plugins';
import type { OwnershipScope } from '../database/ownership-scope';
import type { Skill } from '../entities/skill.entity';
import type { SkillFile } from '../entities/skill-file.entity';
import type { SkillFilesService } from '../skills/skill-files.service';
import type { SkillsService } from '../skills/skills.service';
import {
    refusedPackageName,
    refusedSkillName,
    type AgentPluginExportService,
    type ExportSkillFileInput,
    type ExportSkillInput,
} from './export.service';

export const MAX_PACKAGE_SKILLS = 100;
/** The archive is built in memory, so the files it carries need a ceiling. */
export const MAX_PACKAGE_FILE_BYTES = 50 * 1024 * 1024;

export interface SkillPackageSelection {
    readonly id: string;
    /** The name to use in the package when the Skill's own name is refused. */
    readonly name?: string;
}

export interface SkillPackageInput {
    readonly name: string;
    readonly skills: readonly SkillPackageSelection[];
}

export type SkillPackageProblemReason =
    | 'name_refused'
    | 'name_repeated'
    | 'description_missing'
    | 'description_too_long'
    | 'tools_unusable'
    | 'file_unreadable';

/** What keeps one selected Skill out of the package, so the screen can name it and offer a way on. */
export interface SkillPackageProblem {
    readonly skillId: string;
    readonly title: string;
    readonly reason: SkillPackageProblemReason;
    readonly name?: string;
    readonly suggestion?: string;
    readonly detail?: string;
}

export type SkillPackageRefusalCode =
    'skill_package_name_refused' | 'skill_package_skills_refused' | 'skill_package_too_large';

/** Reads the stored bytes of a companion file the person owns, or `null` when they are gone. */
export interface SkillFileBytesReader {
    readBytes(input: { userId: string; uploadId: string }): Promise<Uint8Array | null>;
}

export interface BuiltSkillPackage {
    readonly filename: string;
    readonly zip: Buffer;
}

interface NamedSkill {
    readonly skill: Skill;
    readonly name: string;
}

function refusal(
    code: SkillPackageRefusalCode,
    message: string,
    extra: Record<string, unknown> = {},
): BadRequestException {
    return new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message,
        code,
        ...extra,
    });
}

/** Builds one package out of Skills the person can see, and refuses rather than leaving one out. */
export class SkillPackageService {
    constructor(
        private readonly skills: SkillsService,
        private readonly skillFiles: SkillFilesService,
        private readonly exporter: AgentPluginExportService,
        private readonly bytes: SkillFileBytesReader,
    ) {}

    async build(
        userId: string,
        input: SkillPackageInput,
        scope?: OwnershipScope,
    ): Promise<BuiltSkillPackage> {
        this.assertPackageName(input.name);

        const selected = await this.loadSkills(userId, input.skills, scope);
        const problems = this.findProblems(selected);
        this.assertNoProblems(problems);

        const skills = await this.withFiles(userId, selected);
        const built = await this.exporter.buildPackage({
            manifest: {
                name: input.name,
                extensions: { [EVER_WORKS_EXTENSION_NAMESPACE]: this.platformFields(selected) },
            },
            skills,
        });
        const zip = await this.exporter.toZip(built.files, built.attachments);

        return { filename: `${input.name}.zip`, zip };
    }

    private assertPackageName(name: string): void {
        const refused = refusedPackageName(name);
        if (!refused) return;
        throw refusal('skill_package_name_refused', refused.reason, {
            suggestion: refused.suggestion,
        });
    }

    private assertNoProblems(problems: readonly SkillPackageProblem[]): void {
        if (problems.length === 0) return;
        const titles = problems.map((problem) => `"${problem.title}"`).join(', ');
        throw refusal(
            'skill_package_skills_refused',
            `These skills cannot go into the package yet: ${titles}.`,
            { problems },
        );
    }

    private async loadSkills(
        userId: string,
        selection: readonly SkillPackageSelection[],
        scope?: OwnershipScope,
    ): Promise<NamedSkill[]> {
        const byId = new Map(selection.map((entry) => [entry.id, entry]));
        const loaded: NamedSkill[] = [];
        for (const entry of byId.values()) {
            const skill = await this.skills.getOne(userId, entry.id, scope);
            loaded.push({ skill, name: entry.name ?? skill.slug });
        }
        return loaded;
    }

    private findProblems(selected: readonly NamedSkill[]): SkillPackageProblem[] {
        const taken = new Set<string>();
        const problems: SkillPackageProblem[] = [];
        for (const entry of selected) {
            const problem = this.nameProblem(entry, taken) ?? this.contentProblem(entry);
            taken.add(entry.name);
            if (problem) problems.push(problem);
        }
        return problems;
    }

    private nameProblem(
        { skill, name }: NamedSkill,
        taken: ReadonlySet<string>,
    ): SkillPackageProblem | null {
        const refused = refusedSkillName(name);
        if (refused) {
            return {
                skillId: skill.id,
                title: skill.title,
                reason: 'name_refused',
                name,
                suggestion: refused.suggestion,
                detail: refused.reason,
            };
        }
        if (!taken.has(name)) return null;
        return {
            skillId: skill.id,
            title: skill.title,
            reason: 'name_repeated',
            name,
            suggestion: this.freeName(name, taken),
        };
    }

    private freeName(name: string, taken: ReadonlySet<string>): string | undefined {
        for (let copy = 2; copy <= MAX_PACKAGE_SKILLS + 1; copy += 1) {
            const candidate = `${name}-${copy}`;
            const refused = refusedSkillName(candidate);
            const free = refused?.suggestion ?? candidate;
            if (!taken.has(free)) return free;
        }
        return undefined;
    }

    private contentProblem({ skill }: NamedSkill): SkillPackageProblem | null {
        const base = { skillId: skill.id, title: skill.title };
        const description = skill.description ?? '';
        if (description.trim().length === 0) {
            return { ...base, reason: 'description_missing' };
        }
        if (description.length > SKILL_DESCRIPTION_MAX_LENGTH) {
            return {
                ...base,
                reason: 'description_too_long',
                detail: String(SKILL_DESCRIPTION_MAX_LENGTH),
            };
        }
        // The standard writes the allowed tools as one line split on spaces, so a
        // tool with a space in it would come back as two different tools.
        const unusable = this.allowedTools(skill).filter((tool) => /^$|\s/u.test(tool));
        if (unusable.length > 0) {
            return { ...base, reason: 'tools_unusable', detail: unusable.join(', ') };
        }
        return null;
    }

    private allowedTools(skill: Skill): string[] {
        const tools = skill.frontmatter?.allowedTools;
        if (!Array.isArray(tools)) return [];
        return tools.filter((tool) => typeof tool === 'string');
    }

    private async withFiles(
        userId: string,
        selected: readonly NamedSkill[],
    ): Promise<ExportSkillInput[]> {
        const problems: SkillPackageProblem[] = [];
        const skills: ExportSkillInput[] = [];
        let totalBytes = 0;

        for (const { skill, name } of selected) {
            const stored = await this.skillFiles.list(userId, skill.id);
            totalBytes += stored.reduce((sum, file) => sum + file.sizeBytes, 0);
            this.assertSize(totalBytes);

            const { files, unreadable } = await this.readFiles(userId, stored);
            if (unreadable.length > 0) {
                problems.push({
                    skillId: skill.id,
                    title: skill.title,
                    reason: 'file_unreadable',
                    detail: unreadable.join(', '),
                });
            }
            skills.push(this.toExportSkill(skill, name, files));
        }

        this.assertNoProblems(problems);
        return skills;
    }

    private assertSize(totalBytes: number): void {
        if (totalBytes <= MAX_PACKAGE_FILE_BYTES) return;
        const megabytes = MAX_PACKAGE_FILE_BYTES / (1024 * 1024);
        throw refusal(
            'skill_package_too_large',
            `The files of these skills are larger than ${megabytes} MB together. Choose fewer skills.`,
            { limitMb: megabytes },
        );
    }

    private async readFiles(
        userId: string,
        stored: readonly SkillFile[],
    ): Promise<{ files: ExportSkillFileInput[]; unreadable: string[] }> {
        const files: ExportSkillFileInput[] = [];
        const unreadable: string[] = [];
        for (const file of stored) {
            const content = await this.bytes.readBytes({ userId, uploadId: file.uploadId });
            if (content) {
                files.push({ filename: file.filename, kind: file.kind, content });
            } else {
                unreadable.push(file.filename);
            }
        }
        return { files, unreadable };
    }

    private toExportSkill(
        skill: Skill,
        name: string,
        files: readonly ExportSkillFileInput[],
    ): ExportSkillInput {
        const base: ExportSkillInput = {
            slug: name,
            description: skill.description,
            body: skill.instructionsMd ?? '',
            files,
        };
        const declaresTools = Array.isArray(skill.frontmatter?.allowedTools);
        if (!declaresTools) return base;
        return { ...base, allowedTools: this.allowedTools(skill) };
    }

    private platformFields(selected: readonly NamedSkill[]): Record<string, unknown> {
        const skills: Record<string, unknown> = {};
        for (const { skill, name } of selected) {
            const fields: Record<string, unknown> = { title: skill.title, version: skill.version };
            if (skill.sourceCatalogSlug) fields.catalogSkill = skill.sourceCatalogSlug;
            skills[name] = fields;
        }
        return { skills };
    }
}
