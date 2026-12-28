import type { Skill } from '../../entities/skill.entity';
import { changedSinceInstall, hashCatalogContent, isNewerCatalogVersion } from '../catalog-update';

const CONTENT = {
    title: 'House style',
    description: 'How we write',
    frontmatter: { name: 'house-style', description: 'How we write' },
    body: 'Short sentences.',
};

function makeInstalled(over: Partial<Skill> = {}): Skill {
    const { body, ...header } = CONTENT;
    return {
        ...header,
        instructionsMd: body,
        sourceContentHash: hashCatalogContent(CONTENT),
        ...over,
    } as Skill;
}

describe('changedSinceInstall', () => {
    it('is false for a Skill as the catalog wrote it, in any order of its header fields', () => {
        const frontmatter = { description: 'How we write', name: 'house-style' };

        expect(changedSinceInstall(makeInstalled())).toBe(false);
        expect(changedSinceInstall(makeInstalled({ frontmatter }))).toBe(false);
    });

    it.each<[string, Partial<Skill>]>([
        ['text', { instructionsMd: 'Long sentences.' }],
        ['title', { title: 'My style' }],
        ['header fields', { frontmatter: { ...CONTENT.frontmatter, allowedTools: ['search'] } }],
    ])('is true when the person changed the %s', (_part, change) => {
        expect(changedSinceInstall(makeInstalled(change))).toBe(true);
    });

    it('is not known for a Skill installed before the hash was kept', () => {
        expect(changedSinceInstall(makeInstalled({ sourceContentHash: null }))).toBeNull();
    });
});

describe('isNewerCatalogVersion', () => {
    it.each([
        ['1.1.0', '1.0.0', true],
        ['1.10.0', '1.9.0', true],
        ['1.0.0', '1.0.0', false],
        ['1.0.0', '1.1.0', false],
        ['summer', 'spring', true],
    ])('offers %s to a Skill at %s: %s', (offered, installed, expected) => {
        expect(isNewerCatalogVersion(offered, installed)).toBe(expected);
    });
});
