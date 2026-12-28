import { NotFoundException } from '@nestjs/common';
import { AgentPluginExportService } from './export.service';
import { SkillPackageService } from './skill-package.service';

const OWNER = 'user-maya';
const RELEASE_NOTES = '11111111-1111-4111-8111-111111111111';
const BRAND_VOICE = '22222222-2222-4222-8222-222222222222';
const FOREIGN = '33333333-3333-4333-8333-333333333333';

const skillRow = (over: Record<string, unknown> = {}) => ({
    id: RELEASE_NOTES,
    slug: 'release-notes',
    title: 'Release notes',
    description: 'Draft release notes from a changelog.',
    frontmatter: { name: 'release-notes', description: 'x', allowedTools: ['Read', 'Grep'] },
    instructionsMd: '# Release notes\n\nRead the changelog first.\n',
    version: '1.2.0',
    ...over,
});

const fileRow = (over: Record<string, unknown> = {}) => ({
    id: 'file-1',
    filename: 'collect.py',
    kind: 'script',
    uploadId: 'hash-1',
    sizeBytes: 12,
    ...over,
});

function setup(
    rows: ReturnType<typeof skillRow>[],
    files: Record<string, ReturnType<typeof fileRow>[]> = {},
    bytes: Record<string, string> = { 'hash-1': 'print("hi")\n' },
) {
    const getOne = jest.fn(async (_userId: string, id: string, _scope?: unknown) => {
        const row = rows.find((candidate) => candidate.id === id);
        if (!row) throw new NotFoundException(`Skill ${id} not found.`);
        return row;
    });
    const list = jest.fn(async (_userId: string, id: string) => files[id] ?? []);
    const readBytes = jest.fn(async ({ uploadId }: { uploadId: string }) => {
        const content = bytes[uploadId];
        return content === undefined ? null : Buffer.from(content);
    });
    const service = new SkillPackageService(
        { getOne } as never,
        { list } as never,
        new AgentPluginExportService(),
        { readBytes } as never,
    );
    return { service, getOne };
}

async function entriesOf(zip: Buffer): Promise<Record<string, string>> {
    const { default: JSZip } = await import('jszip');
    const archive = await JSZip.loadAsync(zip);
    const entries: Record<string, string> = {};
    for (const [path, entry] of Object.entries(archive.files)) {
        if (!entry.dir) entries[path] = await entry.async('string');
    }
    return entries;
}

async function refusalOf(promise: Promise<unknown>): Promise<Record<string, any>> {
    const error = await promise.then(
        () => null,
        (reason) => reason,
    );
    return error.getResponse();
}

describe('SkillPackageService', () => {
    it('packs the chosen skills with their files, tools and titles', async () => {
        const { service, getOne } = setup(
            [skillRow()],
            {
                [RELEASE_NOTES]: [
                    fileRow(),
                    fileRow({ filename: 'style.md', kind: 'reference', uploadId: 'hash-2' }),
                ],
            },
            { 'hash-1': 'print("hi")\n', 'hash-2': 'Short sentences.\n' },
        );
        const scope = { tenantId: 't', organizationId: 'o' };

        const built = await service.build(
            OWNER,
            { name: 'maya.writing', skills: [{ id: RELEASE_NOTES }] },
            scope,
        );

        expect(built.filename).toBe('maya.writing.zip');
        expect(getOne).toHaveBeenCalledWith(OWNER, RELEASE_NOTES, scope);
        const entries = await entriesOf(built.zip);
        expect(Object.keys(entries).sort()).toEqual([
            'plugin.json',
            'skills/release-notes/SKILL.md',
            'skills/release-notes/references/style.md',
            'skills/release-notes/scripts/collect.py',
        ]);
        expect(entries['skills/release-notes/SKILL.md']).toContain('allowed-tools: Read Grep');
        expect(entries['skills/release-notes/scripts/collect.py']).toBe('print("hi")\n');
        expect(JSON.parse(entries['plugin.json']).extensions['works.ever'].skills).toEqual({
            'release-notes': { title: 'Release notes', version: '1.2.0' },
        });
    });

    it('answers not found for a skill the person cannot see', async () => {
        const { service } = setup([skillRow()]);

        await expect(
            service.build(OWNER, {
                name: 'maya.writing',
                skills: [{ id: RELEASE_NOTES }, { id: FOREIGN }],
            }),
        ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('suggests a package name when the chosen one is refused', async () => {
        const { service } = setup([skillRow()]);

        const refused = await refusalOf(
            service.build(OWNER, { name: 'Maya Writing', skills: [{ id: RELEASE_NOTES }] }),
        );

        expect(refused).toMatchObject({
            statusCode: 400,
            code: 'skill_package_name_refused',
            suggestion: 'maya-writing',
        });
    });

    it('names each skill it cannot pack and accepts the suggested name', async () => {
        const rows = [
            skillRow(),
            skillRow({ id: BRAND_VOICE, slug: 'brand--voice', title: 'Brand voice' }),
        ];
        const { service } = setup(rows);
        const skills = [{ id: RELEASE_NOTES }, { id: BRAND_VOICE }];

        const refused = await refusalOf(service.build(OWNER, { name: 'maya', skills }));
        expect(refused.code).toBe('skill_package_skills_refused');
        expect(refused.problems).toEqual([
            expect.objectContaining({
                skillId: BRAND_VOICE,
                title: 'Brand voice',
                reason: 'name_refused',
                suggestion: 'brand-voice',
            }),
        ]);

        const renamed = [{ id: RELEASE_NOTES }, { id: BRAND_VOICE, name: 'brand-voice' }];
        const built = await service.build(OWNER, { name: 'maya', skills: renamed });
        const entries = await entriesOf(built.zip);
        expect(entries['skills/brand-voice/SKILL.md']).toContain('name: brand-voice');
    });

    it('refuses two skills under one name instead of losing one', async () => {
        const { service } = setup([skillRow(), skillRow({ id: BRAND_VOICE })]);

        const refused = await refusalOf(
            service.build(OWNER, {
                name: 'maya',
                skills: [{ id: RELEASE_NOTES }, { id: BRAND_VOICE }],
            }),
        );

        expect(refused.problems).toEqual([
            expect.objectContaining({
                skillId: BRAND_VOICE,
                reason: 'name_repeated',
                suggestion: 'release-notes-2',
            }),
        ]);
    });

    it('names a companion file that is gone instead of leaving it out', async () => {
        const { service } = setup([skillRow()], { [RELEASE_NOTES]: [fileRow()] }, {});

        const refused = await refusalOf(
            service.build(OWNER, { name: 'maya', skills: [{ id: RELEASE_NOTES }] }),
        );

        expect(refused.problems).toEqual([
            expect.objectContaining({ reason: 'file_unreadable', detail: 'collect.py' }),
        ]);
    });
});
